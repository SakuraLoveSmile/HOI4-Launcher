import { chromium } from "playwright";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { waitForPreview } from "./preview-server.mjs";

// Command palette acceptance (docs/ui-refactor/features/command-palette.md 6).
const origin = "http://127.0.0.1:4197";
const output = path.resolve("test-results/roadmap-3/p4d");
await fs.mkdir(output, { recursive: true });
const checks = [];
const check = (condition, message) => {
  assert.ok(condition, message);
  checks.push(message);
  console.log("PASS " + message);
};
const server = spawn(
  process.execPath,
  ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", "4197", "--strictPort"],
  { cwd: path.resolve("."), windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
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
  const page = await browser.newPage({ viewport: { width: 1320, height: 900 }, reducedMotion: "reduce" });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const original = HTMLSelectElement.prototype.showPicker;
    window.__pickerSupported = typeof original === "function";
    window.__pickerCalls = 0;
    if (original)
      HTMLSelectElement.prototype.showPicker = function () {
        window.__pickerCalls += 1;
        try {
          return original.call(this);
        } catch {
          return undefined;
        }
      };
  });
  await page.goto(origin + "/?scenario=default");
  await page.locator(".home").waitFor();

  const palette = page.getByRole("dialog", { name: "命令面板" });
  check((await palette.count()) === 0, "the palette stays closed until asked");

  await page.keyboard.press("Control+k");
  await palette.waitFor();
  check(true, "Ctrl+K opens the palette");

  const hint = page.locator(".palette__hints");
  check(await hint.isVisible(), "the pinyin hint row is shown in Chinese");
  check(
    (await page.locator(".palette__hint").count()) === 5,
    "five pinyin examples are offered",
  );

  await page.locator(".palette__input").fill("qh");
  await page.locator(".palette__item").first().waitFor();
  const firstLabel = await page.locator(".palette__item .palette__label").first().innerText();
  check(firstLabel.includes("切换播放集"), "qh finds the switch-playset action: " + firstLabel);

  await page.locator(".palette__input").fill("hh");
  const hhLabels = await page.locator(".palette__item .palette__label").allInnerTexts();
  check(
    hhLabels.some((label) => label.includes("汉化")),
    "hh finds the translation filter",
  );
  await page.screenshot({ path: path.join(output, "palette-qh.png") });

  // Keyboard only: arrow down moves the selection, Enter runs it and closes.
  await page.locator(".palette__input").fill("hh");
  const before = await page.locator(".palette__item[aria-selected='true']").count();
  check(before === 1, "exactly one item is selected");
  await page.keyboard.press("ArrowDown");
  const after = await page.locator(".palette__item[aria-selected='true']").count();
  check(after === 1, "arrow keys move the selection");
  await page.keyboard.press("Escape");
  await palette.waitFor({ state: "hidden" });
  check(true, "Esc closes the palette");

  await page.keyboard.press("Control+k");
  await palette.waitFor();
  await page.locator(".palette__input").fill("设置");
  await page.locator(".palette__item").first().waitFor();
  await page.keyboard.press("Enter");
  await palette.waitFor({ state: "hidden" });
  await page.getByRole("heading", { level: 1, name: "设置" }).waitFor();
  check(true, "Enter runs the selected entry and closes the palette");

  // P4d: an empty query shows this run's recent commands, padded to four, and stays
  // keyboard navigable.
  await page.keyboard.press("Control+k");
  await palette.waitFor();
  await page.getByText("最近使用", { exact: true }).waitFor();
  check(
    (await page.locator(".palette__item").count()) >= 4,
    "an empty query shows the recent group padded to at least four entries",
  );
  check(
    (await page.getByText("输入关键词搜索页面、模组、播放集或操作。", { exact: true }).count()) === 0,
    "the empty-query prompt is replaced by recent entries",
  );
  await page.keyboard.press("Escape");
  await palette.waitFor({ state: "hidden" });

  // P4d: settings commands jump to the row and flash it.
  await page.keyboard.press("Control+k");
  await page.locator(".palette__input").fill("界面缩放");
  await page
    .getByRole("option", { name: /设置 › 常规 › 界面缩放/ })
    .click();
  await palette.waitFor({ state: "hidden" });
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-setting="ui-scale"]')
        ?.classList.contains("is-flashing"),
  );
  check(true, "a settings command reveals and flashes the settings row");
  check(
    (await page
      .getByRole("button", { name: /常规/ })
      .first()
      .getAttribute("aria-current")) === "true",
    "the settings command opens the matching group",
  );

  await page.keyboard.press("Control+k");
  await page.locator(".palette__input").fill("渲染器");
  await page
    .getByRole("option", { name: /设置 › 游戏 › 渲染器/ })
    .click();
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-setting="game-option.renderer"]')
        ?.classList.contains("is-flashing"),
  );
  check(true, "a game-internal option row can be focused by id");

  // Ctrl+P focuses/opens the dock playset picker without throwing.
  await page.keyboard.press("Control+p");
  const picker = await page.evaluate(() => ({
    supported: window.__pickerSupported,
    calls: window.__pickerCalls,
    active: document.activeElement?.getAttribute("aria-label") || "",
  }));
  check(
    picker.active === "播放集",
    "Ctrl+P focuses the dock playset select",
  );
  if (picker.supported)
    check(picker.calls > 0, "Ctrl+P calls showPicker when the browser supports it");
  // Close the native picker and leave the select before the next shortcut.
  await page.keyboard.press("Escape");
  await page.getByRole("heading", { level: 1, name: "设置" }).click();

  // Alt+2 jumps to the second nav page (mod library), straight from the keyboard.
  await page.keyboard.press("Alt+2");
  await page.getByRole("heading", { level: 1, name: "模组管理" }).waitFor();
  check(true, "Alt+2 switches to the second page");

  // P4d: a mod command clears hiding filters, reveals and flashes the library row and
  // the member row when the mod is in the active playset.
  await page.getByLabel("搜索模组库", { exact: true }).fill("zzz");
  await page.getByLabel("模组状态", { exact: true }).selectOption("out");
  await page.keyboard.press("Control+k");
  await page.locator(".palette__input").fill("The Road to 56");
  await page
    .locator(".palette__item")
    .filter({ has: page.locator(".palette__label", { hasText: "The Road to 56" }) })
    .first()
    .click();
  await palette.waitFor({ state: "hidden" });
  await page.getByRole("heading", { level: 1, name: "模组管理" }).waitFor();
  check(
    (await page.getByLabel("搜索模组库", { exact: true }).inputValue()) === "",
    "a mod command clears the name filter",
  );
  check(
    (await page.getByLabel("模组状态", { exact: true }).inputValue()) === "all",
    "a mod command clears the status filter",
  );
  await page.waitForFunction(() => {
    const rows = [...document.querySelectorAll('li[data-mod-id="demo-road"]')];
    return (
      rows.length === 2 &&
      rows.every((row) => row.classList.contains("is-flashing"))
    );
  });
  check(true, "the library row and the member row flash together");

  // P2-3: the translation-only action sets a removable category filter.
  await page.keyboard.press("Control+k");
  await page.locator(".palette__input").fill("只看汉化模组");
  await page
    .locator(".palette__item")
    .filter({ has: page.locator(".palette__label", { hasText: "只看汉化模组" }) })
    .first()
    .click();
  await page.locator(".mods-filter-tag").waitFor();
  check(
    (await page.locator(".mods-filter-tag").innerText()).includes("类别：汉化"),
    "the translation command adds a category filter tag",
  );
  check(
    (await page
      .getByRole("list", { name: "模组库列表" })
      .locator("li[data-mod-id]")
      .count()) === 1,
    "the category filter only shows translation mods",
  );
  await page.locator(".mods-filter-tag").click();
  check(
    (await page.locator(".mods-filter-tag").count()) === 0,
    "the category filter can be removed",
  );

  // P4d: no results still offers the Discover search entry.
  await page.keyboard.press("Control+k");
  await page.locator(".palette__input").fill("zzzznotfound");
  await page.getByText("没有找到“zzzznotfound”。", { exact: true }).waitFor();
  await page
    .getByRole("option", { name: "在发现模组里搜索“zzzznotfound”", exact: true })
    .click();
  await page.locator(".workshop").waitFor();
  check(
    (await page.getByLabel("搜索工坊模组", { exact: true }).inputValue()) ===
      "zzzznotfound",
    "the no-results entry opens Discover with the query",
  );

  // The crash-triage command is reachable from the palette.
  await page.keyboard.press("Alt+2");
  await page.getByRole("heading", { level: 1, name: "模组管理" }).waitFor();
  await page.keyboard.press("Control+k");
  await page.locator(".palette__input").fill("崩溃");
  const triageItems = await page.locator(".palette__item .palette__label").allInnerTexts();
  check(
    triageItems.some((label) => label.includes("找出导致崩溃的模组")),
    "the palette offers the crash-triage command",
  );
  await page.screenshot({ path: path.join(output, "palette-triage.png") });
  await page.keyboard.press("Escape");

  check(errors.length === 0, "no page errors: " + errors.join(" | "));
  await page.screenshot({ path: path.join(output, "palette-closed.png") });
} finally {
  await browser?.close();
  server.kill();
}
console.log(JSON.stringify({ ok: true, checks }));
