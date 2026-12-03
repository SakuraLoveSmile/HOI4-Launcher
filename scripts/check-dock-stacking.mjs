import { chromium } from "playwright";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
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
    report[name] = info;
    await page.screenshot({ path: path.join(output, "dock-" + name + ".png"), clip: await page.locator(".shell-sidebar, .sidebar").first().boundingBox().then((box) => ({ x: box.x, y: box.y, width: box.width, height: box.height })) });
  }
  await fs.writeFile(path.join(output, "dock-report.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser?.close();
  server.kill();
}
