import { chromium } from "playwright";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { waitForPreview } from "./preview-server.mjs";

// Pseudo-language gate (roadmap-3 contract 14.2). Every visible element whose text
// has letters or Han characters must be a pseudo run in brackets, data marked
// translate="no", or decoration marked aria-hidden.

const origin = "http://127.0.0.1:4208";
const output = path.resolve("test-results/roadmap-3/p6");
await fs.mkdir(output, { recursive: true });
const server = spawn(
  process.execPath,
  ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", "4208", "--strictPort"],
  { stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
);
let log = "";
server.stdout.on("data", (data) => (log += data));
server.stderr.on("data", (data) => (log += data));
let browser;
const leaks = [];
try {
  await waitForPreview({ server, getLog: () => log, origin });
  browser = await chromium.launch({
    channel: process.env.TEST_BROWSER_CHANNEL || "chrome",
    headless: true,
  });
  const page = await browser.newPage({ viewport: { width: 1320, height: 900 } });
  await page.goto(origin);
  await page.locator("nav button").last().click();
  await page.locator(".language-panel select").selectOption("pseudo");
  await page.waitForTimeout(500);
  const collect = async (label) => {
    const found = await page.evaluate(() => {
      const bad = [];
      for (const element of document.body.querySelectorAll("*")) {
        if (element.children.length) continue;
        const text = (element.textContent || "").trim();
        if (!text) continue;
        if (!/[A-Za-z\u3400-\u9fff]/.test(text)) continue;
        if (/^\[.*\]$/s.test(text)) continue;
        if (element.closest('[translate="no"]')) continue;
        if (element.closest('[aria-hidden="true"]')) continue;
        if (element.closest("script,style")) continue;
        bad.push(text.slice(0, 70));
      }
      return [...new Set(bad)];
    });
    for (const item of found) leaks.push(label + ": " + item);
  };
  const pages = await page.locator("nav button").count();
  for (let index = 0; index < pages; index += 1) {
    await page.locator("nav button").nth(index).click();
    await page.waitForTimeout(400);
    await collect("page-" + index);
  }
  await fs.writeFile(
    path.join(output, "pseudo-report.json"),
    JSON.stringify({ leaks, total: leaks.length }, null, 2) + "\n",
  );
  await page.screenshot({ path: path.join(output, "pseudo-sweep.png") });
  console.log(JSON.stringify({ total: leaks.length, leaks: leaks.slice(0, 20) }, null, 2));
  assert.equal(leaks.length, 0, "pseudo locale leaks: " + leaks.join(" | "));
  console.log("PASS pseudo locale: no untranslated text");
} finally {
  await browser?.close();
  server.kill();
}
