// 自动检测失败时，界面给出的是警告而不是"本地资料已刷新"的成功提示（round 53）。
import assert from "node:assert/strict";
import path from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chromium } from "playwright";
import { waitForPreview, freePort } from "./preview-server.mjs";

const output = path.join("test-results", "0.30.0");
const checks = [];
let browser, server;

function check(condition, label) {
  checks.push({ label, ok: Boolean(condition) });
  if (!condition) throw new Error(label);
}

async function main() {
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  server = spawn(
    process.execPath,
    [
      "node_modules/vite/bin/vite.js",
      "preview",
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "--strictPort",
    ],
    {
      cwd: path.resolve("."),
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let log = "";
  server.stdout.on("data", (data) => (log += data));
  server.stderr.on("data", (data) => (log += data));
  await waitForPreview({ server, getLog: () => log, origin });

  browser = await chromium.launch({
    channel: process.env.TEST_BROWSER_CHANNEL || "msedge",
    headless: true,
  });
  const page = await browser.newPage({
    viewport: { width: 1500, height: 1000 },
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));

  let found = false;
  const state = () => ({
    schemaVersion: 3,
    game: {
      found,
      directory: found ? "D:\\game" : "",
      version: found ? "1.19.5.0" : "",
    },
    paths: { userData: "sandbox", settings: "sandbox/settings.json" },
    mods: [],
    dlc: { items: [], disabledIds: [] },
    warnings: found ? [] : ["未在 Steam 库中找到游戏，请手动选择安装目录。"],
    settings: {
      gameDirectory: found ? "D:\\game" : "",
      launchMode: "normal",
      playsets: [{ id: "default", name: "默认预设", modIds: [], modOrder: [] }],
      activePlaysetId: "default",
      launcherPreferences: { language: "zh-hans", closeOnLaunch: false },
      gameOptions: {},
      gameInstances: [
        {
          id: "default",
          name: "默认版本",
          isolated: false,
          gameDirectory: found ? "D:\\game" : "",
        },
      ],
      activeGameInstanceId: "default",
    },
    continueGame: { available: false, reason: "" },
    launchBlockedReason: "",
    launchStatus: { running: false, pid: null, lastExitCode: null },
  });
  await page.exposeBinding("fixtureInvoke", (_source, method) => {
    const name = String(method);
    if (name === "getState" || name === "detectGame")
      return structuredClone(state());
    if (name === "getNews") return { items: [], error: "" };
    if (name === "getPdxStorageState")
      return {
        storage: { location: "D:\\mods" },
        busy: false,
        recoveryRequired: false,
        job: null,
      };
    if (name === "getLauncherUpdate")
      return { status: "idle", currentVersion: "0.30.0", canInstall: false };
    if (name === "getDisplays") return { displays: [], modes: {} };
    if (name === "getSteamState")
      return { connected: false, account: null, items: [] };
    if (name === "getPdxSubscriptions") return { accountId: null, items: [] };
    if (name === "getPdxDownloads" || name === "getPdxDownloadsState")
      return { job: null, installations: [], bytesPerSecond: 0 };
    if (name === "searchModCatalog")
      return { items: [], totalCount: 0, totalPages: 0, page: 0 };
    if (name === "listModTrash") return [];
    if (name === "getLaunchStatus")
      return { running: false, pid: null, lastExitCode: null };
    if (name === "getModProjects") return { projects: [], busy: false };
    if (name === "getPlaysetSnapshots")
      return {
        snapshots: [],
        notices: [],
        retainedDirectories: [],
        truncated: false,
      };
    if (name === "getAccount")
      return { status: "signed-out", canRemember: true };
    if (name === "getCachePlan") return { targets: [], warnings: [], plan: [] };
    if (name === "listCacheBackups") return [];
    if (name === "listModTrash") return [];
    return null;
  });
  const api = [
    "getState",
    "detectGame",
    "getNews",
    "getPdxStorageState",
    "getLauncherUpdate",
    "getDisplays",
    "getSteamState",
    "getPdxSubscriptions",
    "getPdxDownloads",
    "getPdxDownloadsState",
    "searchModCatalog",
    "listModTrash",
    "getLaunchStatus",
    "getModProjects",
    "getPlaysetSnapshots",
    "getAccount",
    "getCachePlan",
    "listCacheBackups",
    "saveSettings",
    "openLink",
  ];
  await page.addInitScript((names) => {
    window.launcher = Object.fromEntries(
      names.map((name) => [
        name,
        (...args) => window.fixtureInvoke(name, args),
      ]),
    );
  }, api);

  await page.goto(origin);
  await page.waitForSelector("main", { timeout: 60000 });
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.waitForTimeout(2500);

  const toasts = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('[role="status"]')]
        .map((node) => node.textContent.replace(/\s+/g, " ").trim())
        .filter((text) => /本地资料|Steam 库|已刷新/.test(text)),
    );

  // A failed auto-detection: the warning becomes the toast, not a success.
  await page.getByRole("button", { name: "自动检测", exact: true }).click();
  await page.waitForTimeout(1800);
  const failed = await toasts();
  check(
    failed.includes("未在 Steam 库中找到游戏，请手动选择安装目录。"),
    `failed detection reports the warning (got ${JSON.stringify(failed)})`,
  );
  check(
    !failed.includes("本地资料已刷新"),
    "it no longer claims the refresh succeeded",
  );

  // A successful auto-detection keeps the normal message.
  found = true;
  await page.getByRole("button", { name: "自动检测", exact: true }).click();
  await page.waitForTimeout(1800);
  const success = await toasts();
  check(
    success.some((text) => /本地资料已刷新/.test(text)),
    `a successful detection still says 本地资料已刷新 (got ${JSON.stringify(success)})`,
  );
  check(errors.length === 0, "no renderer errors");
  await page.screenshot({ path: path.join(output, "detect-warning.png") });
}

try {
  await main();
  console.log(
    JSON.stringify(
      { ok: true, checks: checks.length, labels: checks.map((c) => c.label) },
      null,
      2,
    ),
  );
} catch (error) {
  console.error(
    JSON.stringify({ ok: false, error: String(error), checks }, null, 2),
  );
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => {});
  server?.kill();
  if (server) await once(server, "exit").catch(() => {});
}
