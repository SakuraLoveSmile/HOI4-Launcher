// 快照进入不可取消阶段时，界面解释为什么没有「取消」按钮（round 63）。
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
  let progress = {
    phase: "committing",
    canCancel: false,
    progress: null,
  };
  const state = {
    schemaVersion: 3,
    game: { found: true, directory: "D:\\game", version: "1.19.5.0" },
    paths: { userData: "sandbox", settings: "sandbox/settings.json" },
    mods: [],
    dlc: { items: [], disabledIds: [] },
    warnings: [],
    settings: {
      gameDirectory: "D:\\game",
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
          gameDirectory: "D:\\game",
        },
      ],
      activeGameInstanceId: "default",
    },
    continueGame: { available: false, reason: "" },
    launchBlockedReason: "",
    launchStatus: { running: false, pid: null, lastExitCode: null },
  };
  await page.exposeBinding("fixtureInvoke", (_s, method) => {
    const n = String(method);
    if (n === "getState" || n === "detectGame") return structuredClone(state);
    if (n === "getPlaysetSnapshotProgress") return structuredClone(progress);
    if (n === "getPlaysetSnapshots")
      return {
        snapshots: [],
        notices: [],
        retainedDirectories: [],
        truncated: false,
      };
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
    if (n === "getAccount") return { status: "signed-out", canRemember: true };
    if (n === "createPlaysetSnapshot")
      // Keep the action pending so the global busy state mounts SnapshotProgress.
      return new Promise(() => {});
    return null;
  });
  const api = [
    "getState",
    "detectGame",
    "getPlaysetSnapshotProgress",
    "getPlaysetSnapshots",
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
    "getAccount",
    "createPlaysetSnapshot",
  ];
  await page.addInitScript((names) => {
    window.launcher = Object.fromEntries(
      names.map((name) => [name, (...a) => window.fixtureInvoke(name, a)]),
    );
  }, api);
  await page.goto(origin);
  await page.waitForSelector("main", { timeout: 60000 });
  await page.waitForTimeout(1200);
  // The snapshots panel is opened from the mod library page.
  await page
    .getByRole("button", { name: /模组管理/ })
    .first()
    .click();
  await page.waitForTimeout(900);
  await page.getByRole("button", { name: "组合快照", exact: true }).click();
  await page.waitForTimeout(600);
  const nameInput = page.getByLabel("快照名称", { exact: true });
  await nameInput.fill("测试快照");
  await page.getByRole("button", { name: "保存当前组合", exact: true }).click();
  await page.waitForTimeout(1000);

  const progressText = () =>
    page.evaluate(() => {
      const node = [...document.querySelectorAll('[role="status"]')].find((n) =>
        /正在保存播放集|正在创建独立本地版本/.test(n.textContent),
      );
      return node?.textContent.replace(/\s+/g, " ").trim() || null;
    });

  const committing = await progressText();
  check(
    /此阶段不可取消，请稍候/.test(committing || ""),
    `a non-cancellable phase explains itself (got ${committing})`,
  );
  check(
    !(await page.getByRole("button", { name: "取消", exact: true }).count()),
    "no cancel button is offered in that phase",
  );

  progress = {
    phase: "copying",
    canCancel: true,
    progress: { index: 1, total: 3 },
  };
  await page.waitForTimeout(900);
  const copying = await progressText();
  check(
    !/此阶段不可取消/.test(copying || ""),
    `cancellable phases do not show the hint (got ${copying})`,
  );
  check(
    Boolean(
      await page.getByRole("button", { name: "取消", exact: true }).count(),
    ),
    "the cancel button returns in a cancellable phase",
  );
  check(errors.length === 0, "no renderer errors");
  await page.screenshot({ path: path.join(output, "snapshot-phase.png") });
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
