import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { waitForPreview } from "./preview-server.mjs";

// Home page acceptance (docs/ui-refactor/pages/home.md). The old full/compact switch
// is gone: there is one layout, built from the continue card and three small cards.
const origin = "http://127.0.0.1:4189";
const output = path.resolve("test-results/home");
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
    "4189",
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
  const context = await browser.newContext({
    viewport: { width: 1320, height: 900 },
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(origin + "/?scenario=default");
  await page.locator(".home").waitFor();

  check(
    (await page.getByRole("heading", { level: 1, name: "总览" }).count()) === 1,
    "home is the page the title row names",
  );
  check(
    await page.locator('section[aria-labelledby="continue-title"]').isVisible(),
    "continue card is labelled for assistive technology",
  );
  check(
    (await page.locator(".home-continue__title").textContent()).length > 0,
    "continue card names the campaign or save",
  );
  check(
    await page
      .getByRole("button", { name: "继续游戏", exact: true })
      .isVisible(),
    "continue card offers the primary action",
  );
  check(
    await page.getByRole("button", { name: "查看游戏统计" }).isVisible(),
    "recent card links to the statistics page",
  );
  check(
    await page.locator('section[aria-labelledby="combo-title"]').isVisible(),
    "current setup card is present",
  );
  check(
    await page.locator('section[aria-labelledby="news-title"]').isVisible(),
    "news card is present",
  );
  check(
    (await page.getByRole("button", { name: "切换到紧凑首页" }).count()) === 0,
    "the layout switch is gone from the interface",
  );
  check(
    (await page.locator(".home button.ui-btn--gold").count()) === 0,
    "home has no solid gold button (the launch dock owns it)",
  );

  await page.setViewportSize({ width: 1000, height: 740 });
  const oneColumn = await page.evaluate(() => {
    const grid = document.querySelector(".home-grid");
    return getComputedStyle(grid).gridTemplateColumns.split(" ").length;
  });
  check(oneColumn === 1, "below 1100px the three cards stack in one column");
  check(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
    "home has no sideways scroll at the minimum size",
  );

  check(errors.length === 0, "no renderer errors: " + errors.join("; "));
  await fs.writeFile(
    path.join(output, "home-ui.json"),
    JSON.stringify({ checks, passed: checks.length }, null, 2) + "\n",
  );
  console.log(
    "UI checks completed: " + checks.length + ". Screenshots: " + output,
  );
} finally {
  await browser?.close();
  if (server.exitCode === null) {
    const exited = once(server, "exit");
    server.kill();
    await exited;
  }
}
