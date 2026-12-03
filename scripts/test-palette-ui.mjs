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

  // Alt+2 jumps to the second nav page (mod library), straight from the keyboard.
  await page.keyboard.press("Alt+2");
  await page.getByRole("heading", { level: 1, name: "模组管理" }).waitFor();
  check(true, "Alt+2 switches to the second page");

  // The crash-triage command is reachable from the palette.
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
