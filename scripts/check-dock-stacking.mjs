import { chromium } from "playwright";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
import path from "node:path";
import { waitForPreview } from "./preview-server.mjs";

const origin = "http://127.0.0.1:4203";
const output = path.resolve("test-results/roadmap-3/p6");
await fs.mkdir(output, { recursive: true });
const server = spawn(
  process.execPath,
  ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", "4203", "--strictPort"],
  { cwd: path.resolve("."), windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
);
let log = "";
server.stdout.on("data", (data) => (log += data));
server.stderr.on("data", (data) => (log += data));
let browser;
try {
  await waitForPreview({ server, getLog: () => log, origin });
  browser = await chromium.launch({ channel: process.env.TEST_BROWSER_CHANNEL || "chrome", headless: true });
  const page = await browser.newPage({ viewport: { width: 1000, height: 740 }, reducedMotion: "reduce" });
  await page.goto(origin);
  await page.locator(".dock__launch").waitFor();
  const report = {};
  const checks = [];
  const check = (value, message) => {
    assert.ok(value, message);
    checks.push(message);
    console.log("PASS " + message);
  };
  for (const [name, label] of [["zh-hans", "简体中文"], ["de", "Deutsch"], ["ru", "Русский"], ["pseudo", "伪语言（长度 +40%）"]]) {
    await page.locator("nav button").last().click();
    await page.locator(".language-panel select").selectOption(name);
    await page.waitForTimeout(500);
    await page.locator("nav button").first().click();
    await page.waitForTimeout(500);
    const info = await page.evaluate(() => {
      const dock = document.querySelector(".dock__launch");
      const main = document.querySelector(".dock__launch-main");
      const rect = main.getBoundingClientRect();
      return {
        stacked: dock.classList.contains("dock__launch--stacked"),
        dockWidth: Math.round(dock.getBoundingClientRect().width),
        mainHeight: Math.round(rect.height),
        overflow: main.scrollWidth > main.clientWidth + 1,
      };
    });
    // Ctrl+P must find the select by a stable data attribute, not the translated
    // aria-label (P2-9).
    await page.keyboard.press("Control+p");
    const ctrlp = await page.evaluate(
      () => document.activeElement?.dataset?.dockSelect || "",
    );
    check(
      ctrlp === "playset",
      `${name}: Ctrl+P focuses the dock playset picker`,
    );
    await page.keyboard.press("Escape");
    report[name] = info;
    await page.screenshot({ path: path.join(output, "dock-" + name + ".png"), clip: await page.locator(".shell-sidebar, .sidebar").first().boundingBox().then((box) => ({ x: box.x, y: box.y, width: box.width, height: box.height })) });
  }

  // Waiting-for-updates state (P2-4): downloading Steam item in the active playset.
  await page.evaluate(() => localStorage.clear());
  await page.goto(origin + "/?scenario=workshop-waiting");
  await page.locator(".dock__launch--waiting").waitFor();
  const waiting = await page.evaluate(() => ({
    status: document.querySelector(".dock__next .dock__status")?.textContent?.trim(),
    disabled: document.querySelector(".dock__launch-main")?.disabled,
    link: [...document.querySelectorAll(".dock__link")].some(
      (node) => node.textContent?.trim() === "仍然启动",
    ),
  }));
  check(
    waiting.status === "1 个模组正在更新（42%）",
    "waiting status shows the byte progress",
  );
  check(waiting.disabled === true, "waiting disables the launch button");
  check(waiting.link === true, "waiting offers the one-time launch link");
  await page.screenshot({ path: path.join(output, "dock-waiting.png") });

  await fs.writeFile(
    path.join(output, "dock-report.json"),
    JSON.stringify({ report, checks }, null, 2) + "\n",
  );
  console.log(JSON.stringify({ report, checks }, null, 2));
} finally {
  await browser?.close();
  server.kill();
}
