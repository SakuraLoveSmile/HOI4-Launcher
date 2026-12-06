import { chromium } from "playwright";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { waitForPreview } from "./preview-server.mjs";

// First-run wizard acceptance (docs/ui-refactor/features/onboarding.md 5). Two scenes:
// a fresh profile and one where no game was found.
const origin = "http://127.0.0.1:4202";
const output = path.resolve("test-results/roadmap-3/p4g");
await fs.mkdir(output, { recursive: true });
const checks = [];
const check = (condition, message) => {
  assert.ok(condition, message);
  checks.push(message);
  console.log("PASS " + message);
};
const server = spawn(
  process.execPath,
  ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", "4202", "--strictPort"],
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

  await page.goto(origin + "/?scenario=onboarding-fresh");
  await page.getByRole("heading", { name: "欢迎使用 IRONCLAD" }).waitFor();
  check(true, "a fresh profile opens the wizard");
  check(
    (await page.locator(".shell-sidebar, .sidebar").count()) === 0,
    "the wizard has no sidebar",
  );
  check(
    (await page.getByRole("button", { name: "下一步", exact: true }).isDisabled()) === false,
    "step 1 can continue when the game was found",
  );
  check(
    (await page.getByText("找到游戏了", { exact: true }).count()) === 1,
    "step 1 reports the detected game",
  );
  check(
    await page.getByText("同时添加另一个游戏版本", { exact: true }).isVisible(),
    "step 1 offers the second detected installation",
  );
  // P1-1: the app bag must forward selectGameDirectory and the page must re-read the
  // snapshot so the new path is visible instead of staying on stale data.
  await page.getByRole("button", { name: "更改", exact: true }).click();
  await page.waitForFunction(() =>
    document.querySelector(".onboarding-check__path")?.textContent?.includes("HOI4 Preview"),
  );
  check(true, "changing the game directory refreshes the onboarding snapshot");
  await page.screenshot({ path: path.join(output, "onboarding-step-1.png") });

  await page.getByRole("button", { name: "下一步", exact: true }).click();
  await page.getByText("Steam 已连接", { exact: true }).waitFor();
  check(true, "step 2 shows the Steam state");
  const instances = await page.evaluate(
    () =>
      JSON.parse(localStorage.getItem("ironclad-preview")).gameInstances.length,
  );
  check(
    instances === 2,
    "step 1 adds the detected second installation as an isolated instance",
  );
  check(
    (await page.getByLabel("启动游戏前检查创意工坊更新").count()) === 1,
    "step 2 carries the Workshop switch",
  );
  await page.screenshot({ path: path.join(output, "onboarding-step-2.png") });

  await page.getByRole("button", { name: "下一步", exact: true }).click();
  await page.getByText("导入播放集", { exact: true }).waitFor();
  check(true, "step 3 offers the import step");
  await page.screenshot({ path: path.join(output, "onboarding-step-3.png") });

  await page.getByRole("button", { name: "开始使用", exact: true }).click();
  await page.locator(".home").waitFor();
  check(true, "finishing lands on the dashboard");
  check(
    (await page
      .locator('.dock__select[aria-label="播放集"] option:checked')
      .textContent()) === "官方预设（示例）",
    "finishing imports the selected official playset",
  );
  const onboarding = await page.evaluate(
    () => window.__ironcladPreviewOnboarding.bindings,
  );
  check(
    onboarding.map((item) => item.filename).join(",") ===
      "铁人.hoi4,autosave.hoi4",
    "finishing binds the recent saves",
  );

  // The settings entry can bring it back.
  await page.getByRole("button", { name: /设置/ }).first().click();
  await page.getByRole("button", { name: "重新运行", exact: true }).click();
  await page.getByRole("heading", { name: "欢迎使用 IRONCLAD" }).waitFor();
  check(true, "the settings button re-opens the wizard");

  // Re-running must not import the same official playset again.
  await page
    .locator(".onboarding-options input[type=checkbox]")
    .first()
    .uncheck();
  await page.getByRole("button", { name: "下一步", exact: true }).click();
  await page.getByText("Steam 已连接", { exact: true }).waitFor();
  await page.getByRole("button", { name: "下一步", exact: true }).click();
  await page.getByText("已导入", { exact: true }).waitFor();
  check(
    await page.locator(".onboarding-options input[type=checkbox]").first().isDisabled(),
    "an already imported official playset is disabled",
  );
  await page.getByRole("button", { name: "开始使用", exact: true }).click();
  await page.locator(".home").waitFor();
  const importedCount = await page.evaluate(
    () =>
      JSON.parse(localStorage.getItem("ironclad-preview")).playsets.filter(
        (playset) =>
          typeof playset.origin === "string" &&
          playset.origin.startsWith("paradox:"),
      ).length,
  );
  check(
    importedCount === 1,
    "re-running the wizard does not import the official playset twice",
  );

  // No game: step 1 cannot continue, but skipping still works.
  await page.goto(origin + "/?scenario=onboarding-no-game");
  await page.getByText("没有找到游戏", { exact: true }).waitFor();
  check(
    (await page.getByRole("button", { name: "下一步", exact: true }).isDisabled()) === true,
    "without a game the next button is disabled",
  );
  await page.screenshot({ path: path.join(output, "onboarding-no-game.png") });
  await page.getByRole("button", { name: "跳过，之后在设置里补", exact: true }).click();
  await page.locator(".home").waitFor();
  check(true, "skipping works without a game");

  // P1-1/P1-2: selecting a directory and connecting Steam both refresh the snapshot;
  // the no-game fixture starts disconnected with no official playsets.
  await page.goto(origin + "/?scenario=onboarding-no-game");
  await page.getByText("没有找到游戏", { exact: true }).waitFor();
  await page.getByRole("button", { name: "选择目录", exact: true }).click();
  await page.getByRole("button", { name: "下一步", exact: true }).waitFor();
  check(
    (await page.getByRole("button", { name: "下一步", exact: true }).isDisabled()) === false,
    "choosing a directory refreshes the no-game snapshot",
  );
  await page.getByRole("button", { name: "下一步", exact: true }).click();
  await page.getByText("还没连接 Steam", { exact: true }).waitFor();
  check(true, "the no-game fixture starts with Steam disconnected");
  await page.getByRole("button", { name: "连接 Steam", exact: true }).click();
  await page.getByText("Steam 已连接", { exact: true }).waitFor();
  check(true, "connecting Steam refreshes the onboarding snapshot");
  await page.getByRole("button", { name: "跳过，之后在设置里补", exact: true }).click();
  await page.locator(".home").waitFor();
  check(true, "skipping works after recovering from the no-game state");

  // A failed import leaves the wizard usable and offers the documented fallback.
  await page.evaluate(() => localStorage.removeItem("ironclad-preview"));
  await page.goto(origin + "/?scenario=onboarding-fresh");
  await page.getByRole("heading", { name: "欢迎使用 IRONCLAD" }).waitFor();
  await page.evaluate(() => {
    window.__ironcladPreviewOnboarding.failImport = true;
  });
  await page
    .locator(".onboarding-options input[type=checkbox]")
    .first()
    .uncheck();
  await page.getByRole("button", { name: "下一步", exact: true }).click();
  await page.getByText("Steam 已连接", { exact: true }).waitFor();
  await page.getByRole("button", { name: "下一步", exact: true }).click();
  await page.getByRole("button", { name: "开始使用", exact: true }).click();
  await page.getByText("模拟导入失败", { exact: false }).waitFor();
  check(
    await page.getByRole("button", { name: "仍然开始使用", exact: true }).isVisible(),
    "a failed import offers the still-start fallback",
  );
  await page.getByRole("button", { name: "仍然开始使用", exact: true }).click();
  await page.locator(".home").waitFor();
  check(true, "the fallback writes completion and reaches the dashboard");

  // A completion write failure must be visible and must not navigate away.
  await page.goto(origin + "/?scenario=onboarding-fresh");
  await page.getByRole("heading", { name: "欢迎使用 IRONCLAD" }).waitFor();
  await page.evaluate(() => {
    window.__ironcladPreviewOnboarding.failSave = true;
  });
  await page.getByRole("button", { name: "跳过，之后在设置里补", exact: true }).click();
  await page
    .getByText("无法保存引导完成状态，请重试。", { exact: true })
    .waitFor();
  check(
    (await page.locator(".home").count()) === 0,
    "a completion save failure stays in the wizard and shows the error",
  );
  await page.evaluate(() => {
    window.__ironcladPreviewOnboarding.failSave = false;
  });

  check(errors.length === 0, "no page errors: " + errors.join(" | "));
} finally {
  await browser?.close();
  server.kill();
}
console.log(JSON.stringify({ ok: true, checks }));
