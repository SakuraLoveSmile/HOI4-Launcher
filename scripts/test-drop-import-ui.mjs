import { chromium } from "playwright";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { waitForPreview } from "./preview-server.mjs";

// Drag-in import acceptance (docs/ui-refactor/features/drop-import.md 6). The browser
// builds a real DataTransfer with a File so the window listeners see the same events a
// desktop drop produces; preview paths are preview://<name>.
const origin = "http://127.0.0.1:4201";
const output = path.resolve("test-results/roadmap-3/p4e");
await fs.mkdir(output, { recursive: true });
const checks = [];
const check = (condition, message) => {
  assert.ok(condition, message);
  checks.push(message);
  console.log("PASS " + message);
};
const server = spawn(
  process.execPath,
  [
    "node_modules/vite/bin/vite.js",
    "preview",
    "--host",
    "127.0.0.1",
    "--port",
    "4201",
    "--strictPort",
  ],
  {
    cwd: path.resolve("."),
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  },
);
let serverLog = "";
server.stdout.on("data", (data) => (serverLog += data));
server.stderr.on("data", (data) => (serverLog += data));
let browser;
try {
  await waitForPreview({ server, getLog: () => serverLog, origin });
  browser = await chromium.launch({
    channel: process.env.TEST_BROWSER_CHANNEL || "msedge",
    headless: true,
  });
  const page = await browser.newPage({
    viewport: { width: 1320, height: 900 },
    reducedMotion: "reduce",
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(origin + "/?scenario=default");
  await page.locator(".home").waitFor();

  const drop = async (name, type) => {
    await page.evaluate(
      ([fileName, mime]) => {
        const transfer = new DataTransfer();
        transfer.items.add(new File(["fixture"], fileName, { type: mime }));
        window.dispatchEvent(
          new DragEvent("dragenter", { dataTransfer: transfer, bubbles: true }),
        );
        window.dispatchEvent(
          new DragEvent("drop", { dataTransfer: transfer, bubbles: true }),
        );
      },
      [name, type],
    );
  };

  // Dragging shows the overlay; the ZIP row is highlighted.
  await page.evaluate(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(["x"], "mod.zip", { type: "application/zip" }));
    window.dispatchEvent(
      new DragEvent("dragenter", { dataTransfer: transfer, bubbles: true }),
    );
  });
  await page.locator(".drop-overlay").waitFor();
  check(true, "dragging a file in shows the overlay");
  check(
    (await page.locator(".drop-overlay__rows li.is-on").count()) === 1,
    "the ZIP row is the one highlighted",
  );
  await page.screenshot({ path: path.join(output, "drop-overlay.png") });
  await page.evaluate(() => {
    window.dispatchEvent(new DragEvent("dragleave", { bubbles: true }));
  });
  await page.waitForTimeout(200);

  const storedSettings = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem("ironclad-preview")));
  const activePlayset = async () => {
    const settings = await storedSettings();
    return settings.playsets.find(
      (item) => item.id === settings.activePlaysetId,
    );
  };

  // Closing the identification dialog ignores the late reply and a new drag starts
  // cleanly.
  await drop("slow.zip", "application/zip");
  await page.getByRole("dialog").waitFor();
  await page.getByRole("button", { name: "关闭对话框" }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.waitForTimeout(900);
  check(
    (await page.getByRole("dialog").count()) === 0,
    "cancelling identification ignores the late result",
  );

  // ZIP -> project dialog. The preview declares Kaiserreich as a reference and the
  // active playset contains The Road to 56, so the insertion point is explicit.
  await drop("MyMod.zip", "application/zip");
  let dialog = page.getByRole("dialog");
  await dialog.waitFor();
  check(
    (await dialog.getByText("导入本地项目", { exact: true }).count()) >= 1,
    "a zip opens the local-project dialog",
  );
  check(
    (await dialog.getByText("42 个文件", { exact: false }).count()) === 1,
    "the dialog lists the content summary",
  );
  check(
    await dialog
      .getByText("导入后加入“我的 1936”，排在 The Road to 56 之后", {
        exact: true,
      })
      .isVisible(),
    "the project option names the insertAfter member",
  );
  await page.screenshot({ path: path.join(output, "drop-confirm.png") });
  await page.getByRole("button", { name: "导入本地项目", exact: true }).click();
  await page.locator(".ui-undo__item").waitFor();
  check(
    await page
      .locator(".ui-undo__item")
      .getByText("已导入本地项目“MyMod”，并加入了“我的 1936”", {
        exact: true,
      })
      .isVisible(),
    "the project toast reports the playset addition",
  );
  const projectModId = "local:ironclad_project_preview.mod";
  const afterImport = await activePlayset();
  check(
    afterImport.modIds.includes(projectModId) &&
      afterImport.modOrder.indexOf(projectModId) ===
        afterImport.modOrder.indexOf("demo-road") + 1,
    "the imported project is enabled directly after insertAfter",
  );
  await page.getByRole("button", { name: "撤销", exact: true }).click();
  await page.locator(".ui-undo__item").waitFor({ state: "hidden" });
  check(
    !(await activePlayset()).modIds.includes(projectModId),
    "undo first restores the playset snapshot",
  );
  check(
    (await page.evaluate(() => window.__ironcladPreviewDrop.undoCalls)) === 1,
    "undo then calls drop:undo",
  );

  // The completion link opens the mod library at the imported project.
  await drop("MyMod2.zip", "application/zip");
  await page.getByRole("button", { name: "导入本地项目", exact: true }).click();
  await page.locator(".ui-undo__item").waitFor();
  await page.getByRole("button", { name: "查看", exact: true }).click();
  await page.getByRole("heading", { level: 1, name: "模组管理" }).waitFor();
  check(true, "the project completion link opens the mod library");

  // JSON -> playset dialog with switchTo off: the previous active playset returns.
  await drop("playset.json", "application/json");
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  check(
    (await dialog.getByText("导入播放集", { exact: true }).count()) >= 1,
    "a playset JSON opens the playset dialog",
  );
  check(
    (await page.getByText("还没订阅", { exact: true }).count()) === 1,
    "missing members are called out",
  );
  const previousActive = (await storedSettings()).activePlaysetId;
  await dialog.getByRole("checkbox").uncheck();
  await page.screenshot({ path: path.join(output, "drop-playset.png") });
  await page.getByRole("button", { name: "导入播放集", exact: true }).click();
  await page.locator(".ui-undo__item").waitFor();
  check(
    (await storedSettings()).activePlaysetId === previousActive,
    "switchTo:false restores the previous playset",
  );
  check(
    await page
      .locator(".ui-undo__item")
      .getByText("，1 个模组等待订阅", { exact: false })
      .isVisible(),
    "the playset toast mentions waiting subscriptions",
  );
  await page.getByRole("button", { name: "去订阅", exact: true }).click();
  await page.locator(".workshop").waitFor();
  const afterSubscribeLink = (await storedSettings()).activePlaysetId;
  check(
    afterSubscribeLink !== previousActive &&
      afterSubscribeLink.startsWith("playset-preview-"),
    "去订阅 switches to the imported playset before opening Discover",
  );
  check(
    await page.locator(".workshop-repair").isVisible(),
    "去订阅 opens the fill-current-playset card",
  );

  // A second import can be undone: the renderer restores the playset before drop:undo.
  const activeBeforeSecond = (await storedSettings()).activePlaysetId;
  await drop("playset2.json", "application/json");
  await page.getByRole("button", { name: "导入播放集", exact: true }).click();
  await page.locator(".ui-undo__item").waitFor();
  await page.getByRole("button", { name: "撤销", exact: true }).click();
  await page.locator(".ui-undo__item").waitFor({ state: "hidden" });
  check(
    (await storedSettings()).activePlaysetId === activeBeforeSecond,
    "playset undo switches back to the previous playset",
  );
  check(
    (await page.evaluate(() => window.__ironcladPreviewDrop.undoCalls)) === 2,
    "playset undo calls drop:undo",
  );

  // .hoi4 -> save dialog, with a link to the selected campaign.
  await drop("China.hoi4", "");
  await page.locator(".drop-checks").first().waitFor();
  check(
    (await page
      .getByRole("dialog")
      .getByText("绑定到战役档案", { exact: true })
      .count()) >= 1,
    "a save opens the campaign dialog",
  );
  check(
    await page
      .getByText("会先复制到当前版本的存档目录 save games，原文件不动。", {
        exact: false,
      })
      .isVisible(),
    "an outside save explains the copy step",
  );
  check(
    await page
      .getByText("复制后改名为 China_1.hoi4。", { exact: false })
      .isVisible(),
    "a duplicate save name explains the rename",
  );
  await page
    .getByRole("button", { name: "绑定到战役档案", exact: true })
    .click();
  await page.locator(".ui-undo__item").waitFor();
  check(
    await page
      .locator(".ui-undo__item")
      .getByText("已绑定到战役档案：CHI", { exact: true })
      .isVisible(),
    "the save binds and reports it",
  );
  await page.screenshot({ path: path.join(output, "drop-done.png") });
  await page.getByRole("button", { name: "查看", exact: true }).click();
  await page.getByRole("heading", { level: 1, name: "战役档案" }).waitFor();
  check(
    (await page.locator("#camp-title").innerText()) === "CHI",
    "the save link opens and selects the campaign",
  );

  // An already bound save changes the primary action to opening the campaign.
  await drop("existing.hoi4", "");
  await page.getByRole("dialog").waitFor();
  check(
    await page
      .getByRole("button", { name: "打开战役档案", exact: true })
      .isVisible(),
    "an existing campaign replaces the bind action",
  );
  await page.getByRole("button", { name: "打开战役档案", exact: true }).click();
  await page.getByRole("heading", { level: 1, name: "战役档案" }).waitFor();
  check(
    (await page.locator("#camp-title").innerText()) === "旧战役",
    "the existing save opens the matching campaign",
  );

  check(errors.length === 0, "no page errors: " + errors.join(" | "));
} finally {
  await browser?.close();
  server.kill();
}
console.log(JSON.stringify({ ok: true, checks }));
