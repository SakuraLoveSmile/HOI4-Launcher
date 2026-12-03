import { chromium } from "playwright";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { waitForPreview } from "./preview-server.mjs";

// Interface scaling (roadmap-3 contract 14.3). Chromium page zoom is equivalent to
// shrinking the viewport by the scale and raising deviceScaleFactor, which is what
// this script simulates for the four steps.

const origin = "http://127.0.0.1:4207";
const output = path.resolve("test-results/roadmap-3/p6");
await fs.mkdir(output, { recursive: true });
const checks = [];
const check = (condition, message) => {
  assert.ok(condition, message);
  checks.push(message);
  console.log("PASS " + message);
};
const server = spawn(
  process.execPath,
  ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", "4207", "--strictPort"],
  { stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
);
let log = "";
server.stdout.on("data", (data) => (log += data));
server.stderr.on("data", (data) => (log += data));
let browser;
try {
  await waitForPreview({ server, getLog: () => log, origin });
  browser = await chromium.launch({
    channel: process.env.TEST_BROWSER_CHANNEL || "chrome",
    headless: true,
  });
  for (const step of [90, 100, 110, 125]) {
    const scale = step / 100;
    const width = Math.round(1320 / scale);
    const height = Math.round(900 / scale);
    const context = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: scale,
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(origin);
    await page.locator(".shell").waitFor();
    const metrics = await page.evaluate(() => ({
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      dock: Boolean(document.querySelector(".dock__launch")),
      sidebar: Boolean(document.querySelector(".shell-sidebar")),
    }));
    check(
      metrics.overflowX <= 0,
      step + "%: no horizontal overflow at " + width + "×" + height,
    );
    check(metrics.dock && metrics.sidebar, step + "%: shell and launch dock render");
    check(errors.length === 0, step + "%: no page errors");
    await page.screenshot({
      path: path.join(output, "scale-" + step + ".png"),
      fullPage: false,
    });
    await context.close();
  }
  // The settings control offers exactly the four steps.
  const page = await browser.newPage({ viewport: { width: 1320, height: 900 } });
  await page.goto(origin);
  await page.locator("nav button").last().click();
  const options = await page
    .locator('[role="radiogroup"][aria-label="界面缩放"] [role="radio"]')
    .allInnerTexts();
  check(
    JSON.stringify(options) === JSON.stringify(["90%", "100%", "110%", "125%"]),
    "settings list the four interface scales",
  );
  await page.locator('[role="radio"]', { hasText: "110%" }).first().click();
  await page.waitForTimeout(400);
  check(
    (await page.getAttribute('[role="radio"] >> text=110%', "aria-checked")) === "true",
    "110% can be selected and stays selected",
  );
  await page.screenshot({
    path: path.join(output, "scale-settings.png"),
    fullPage: false,
  });
  await fs.writeFile(
    path.join(output, "scale-report.json"),
    JSON.stringify({ checks }, null, 2) + "\n",
  );
  console.log(JSON.stringify({ ok: true, checks: checks.length }));
} finally {
  await browser?.close();
  server.kill();
}
