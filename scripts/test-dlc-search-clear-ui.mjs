// DLC 搜索框现在和模组库一样有「清空搜索」按钮（round 66）。
import assert from "node:assert/strict";
import path from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chromium } from "playwright";
import { waitForPreview, freePort } from "./preview-server.mjs";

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
  server.stdout.on("data", (d) => (log += d));
  server.stderr.on("data", (d) => (log += d));
  await waitForPreview({ server, getLog: () => log, origin });
  browser = await chromium.launch({
    channel: process.env.TEST_BROWSER_CHANNEL || "msedge",
    headless: true,
  });
  const page = await browser.newPage({
    viewport: { width: 1500, height: 1000 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const state = {
    schemaVersion: 3,
    game: { found: true, directory: "D:\\game", version: "1.19.5.0" },
    paths: { userData: "sandbox", settings: "sandbox/settings.json" },
    mods: [],
    dlc: {
      items: [
        { id: "dlc/1", name: "Alpha Content", installed: true, enabled: true },
        { id: "dlc/2", name: "Beta Music", installed: true, enabled: true },
      ],
      disabledIds: [],
    },
    warnings: [],
    settings: {
      gameDirectory: "D:\\game",
      launchMode: "normal",
      playsets: [
        {
          id: "default",
          name: "默认预设",
          modIds: [],
          modOrder: [],
          disabledDlcIds: null,
        },
      ],
      activePlaysetId: "default",
      launcherPreferences: { language: "zh-hans", closeOnLaunch: false },
      gameOptions: {},
      gameInstances: [
        {
          id: "default",
          name: "默认版本",
          isolated: false,
          gameDirectory: "D:\\game",
        },
      ],
      activeGameInstanceId: "default",
    },
    continueGame: { available: false, reason: "" },
    launchBlockedReason: "",
    launchStatus: { running: false, pid: null, lastExitCode: null },
  };
  await page.exposeBinding("fixtureInvoke", (_s, m) => {
    const n = String(m);
    if (n === "getState" || n === "detectGame") return structuredClone(state);
    if (n === "getNews") return { items: [], error: "" };
    if (n === "getPdxStorageState")
      return {
        storage: { location: "sandbox" },
        busy: false,
        recoveryRequired: false,
        job: null,
      };
    if (n === "getLauncherUpdate")
      return { status: "idle", currentVersion: "0.30.0", canInstall: false };
    if (n === "getDisplays") return { displays: [], modes: {} };
    if (n === "getSteamState")
      return { connected: false, account: null, items: [] };
    if (n === "getPdxSubscriptions") return { accountId: null, items: [] };
    if (n === "getPdxDownloads" || n === "getPdxDownloadsState")
      return { job: null, installations: [], bytesPerSecond: 0 };
    if (n === "searchModCatalog")
      return { items: [], totalCount: 0, totalPages: 0, page: 0 };
    if (n === "listModTrash") return [];
    if (n === "getLaunchStatus")
      return { running: false, pid: null, lastExitCode: null };
    if (n === "getModProjects") return { projects: [], busy: false };
    if (n === "getPlaysetSnapshots")
      return {
        snapshots: [],
        notices: [],
        retainedDirectories: [],
        truncated: false,
      };
    if (n === "getAccount") return { status: "signed-out", canRemember: true };
    if (n === "getCachePlan") return { targets: [], warnings: [], plan: [] };
    if (n === "listCacheBackups") return [];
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
  ];
  await page.addInitScript((names) => {
    window.launcher = Object.fromEntries(
      names.map((n) => [n, (...a) => window.fixtureInvoke(n, a)]),
    );
  }, api);
  await page.goto(origin);
  await page.waitForSelector("main", { timeout: 60000 });
  await page
    .getByRole("button", { name: /DLC 管理/ })
    .first()
    .click();
  await page.waitForTimeout(1200);
  const search = page.getByLabel("搜索 DLC", { exact: true });
  const clear = page.getByLabel("清空搜索", { exact: true });
  check(
    (await clear.count()) === 0,
    "no clear button while the search is empty",
  );
  await search.fill("Alpha");
  await page.waitForTimeout(600);
  check((await clear.count()) === 1, "typing a query reveals the clear button");
  check(
    (await page.locator(".dlc-card").count()) === 1,
    "the query filters the grid",
  );
  await clear.click();
  await page.waitForTimeout(600);
  check(
    (await search.inputValue()) === "",
    "clearing empties the search field",
  );
  check((await clear.count()) === 0, "the clear button hides itself again");
  check(
    (await page.locator(".dlc-card").count()) === 2,
    "all DLC cards come back",
  );
  check(errors.length === 0, "no renderer errors");
}
try {
  await main();
  console.log(JSON.stringify({ ok: true, checks: checks.length }, null, 2));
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
