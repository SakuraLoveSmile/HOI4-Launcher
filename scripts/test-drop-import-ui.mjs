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

  // ZIP -> project dialog.
  await drop("MyMod.zip", "application/zip");
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  check(
    (await dialog.getByText("导入本地项目", { exact: true }).count()) >= 1,
    "a zip opens the local-project dialog",
  );
  check(
    (await dialog.getByText("42 个文件", { exact: false }).count()) === 1,
    "the dialog lists the content summary",
  );
  await page.screenshot({ path: path.join(output, "drop-confirm.png") });
  await page.getByRole("button", { name: "导入本地项目", exact: true }).click();
  await page.locator(".drop-toast").waitFor();
  check(true, "confirming shows the done toast");
  await page.getByRole("button", { name: "撤销", exact: true }).click();
  await page.locator(".drop-toast").waitFor({ state: "hidden" });
  check(true, "undo closes the toast");

  // JSON -> playset dialog.
  await drop("playset.json", "application/json");
  await page.locator(".drop-checks").first().waitFor();
  check(
    (await page
      .getByRole("dialog")
      .getByText("导入播放集", { exact: true })
      .count()) >= 1,
    "a playset JSON opens the playset dialog",
  );
  check(
    (await page.getByText("还没订阅", { exact: true }).count()) === 1,
    "missing members are called out",
  );
  await page.screenshot({ path: path.join(output, "drop-playset.png") });
  await page.getByRole("button", { name: "取消", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });

  // .hoi4 -> save dialog.
  await drop("China.hoi4", "");
  await page.locator(".drop-checks").first().waitFor();
  check(
    (await page
      .getByRole("dialog")
      .getByText("绑定到战役档案", { exact: true })
      .count()) >= 1,
    "a save opens the campaign dialog",
  );
  await page
    .getByRole("button", { name: "绑定到战役档案", exact: true })
    .click();
  await page.locator(".drop-toast").waitFor();
  check(true, "the save binds and reports it");
  await page.screenshot({ path: path.join(output, "drop-done.png") });
  await page.locator(".drop-toast__close").click();

  check(errors.length === 0, "no page errors: " + errors.join(" | "));
} finally {
  await browser?.close();
  server.kill();
}
console.log(JSON.stringify({ ok: true, checks }));
