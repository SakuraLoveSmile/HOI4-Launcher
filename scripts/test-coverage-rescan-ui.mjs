// A failed coverage re-check must not discard the report being read (round 50).
//
// Measured in round 50: pressing 重新检查覆盖 cleared the report BEFORE awaiting the scan,
// so a cancelled or failed re-check dropped the result and the dialog fell back to
// 「检查当前组合」 with only an error line. The report is only in component state, so
// there was nothing to restore.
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

  const state = {
    schemaVersion: 3,
    game: { found: true, directory: "D:\\game", version: "1.19.5.0" },
    paths: { userData: "sandbox", settings: "sandbox/settings.json" },
    mods: [
      {
        id: "workshop:1",
        name: "Alpha",
        source: "workshop",
        available: true,
        contentPath: "D:\\game\\ws\\1",
        descriptorPath: "D:\\game\\mod\\ugc_1.mod",
        supportedVersion: "1.19.*",
        compatibility: "compatible",
        tags: [],
      },
    ],
    dlc: { items: [], disabledIds: [] },
    warnings: [],
    settings: {
      gameDirectory: "D:\\game",
      launchMode: "normal",
      playsets: [
        {
          id: "default",
          name: "默认预设",
          modIds: ["workshop:1"],
          modOrder: ["workshop:1"],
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
  const report = {
    id: "report-1",
    checkedAt: new Date().toISOString(),
    configurationId: "cfg",
    playsetId: "default",
    playsetName: "默认预设",
    partial: false,
    mods: [
      {
        id: "workshop:1",
        order: 1,
        name: "Alpha",
        fileCount: 12,
        status: "complete",
      },
    ],
    groups: [
      {
        id: "group-1",
        kind: "same-path",
        value: "common/ideas/a.txt",
        evidence: [
          { id: "ev-1", modName: "Alpha", path: "common/ideas/a.txt", line: 3 },
        ],
      },
    ],
    notices: [],
    counts: { files: 12, mods: 1, groups: 1 },
  };
  let scans = 0;
  await page.exposeBinding("fixtureInvoke", (_source, method) => {
    const name = String(method);
    if (name === "getState" || name === "detectGame")
      return structuredClone(state);
    if (name === "scanModCoverage") {
      scans += 1;
      if (scans === 1) return structuredClone(report);
      throw new Error("已取消覆盖检查。");
    }
    if (name === "getModCoverageProgress")
      return { busy: false, index: 0, total: 0, canCancel: false };
    if (name === "readModCoverageEvidence")
      return {
        path: "common/ideas/a.txt",
        line: 3,
        modName: "Alpha",
        text: "text",
        firstLine: 1,
      };
    if (name === "getPlaysetSnapshots")
      return {
        snapshots: [],
        notices: [],
        retainedDirectories: [],
        truncated: false,
      };
    if (name === "getModProjectUpstream")
      return { job: null, available: [], warnings: [] };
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
    return null;
  });
  const api = [
    "getState",
    "detectGame",
    "scanModCoverage",
    "getModCoverageProgress",
    "cancelModCoverage",
    "readModCoverageEvidence",
    "getPlaysetSnapshots",
    "getPlaysetSnapshotProgress",
    "cancelPlaysetSnapshot",
    "createPlaysetSnapshot",
    "verifyPlaysetSnapshot",
    "restorePlaysetSnapshot",
    "discardPlaysetSnapshot",
    "openPlaysetSnapshotFolder",
    "getModProjects",
    "inspectModProject",
    "getModProjectUpstream",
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
  await page
    .getByRole("button", { name: /模组管理/ })
    .first()
    .click();
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "覆盖检查", exact: true }).click();
  const dialog = page.locator('[role="dialog"]');
  await dialog.waitFor();
  await page.getByRole("button", { name: "检查当前组合", exact: true }).click();
  await page.waitForTimeout(1500);
  check(
    (await dialog.innerText()).includes("已检查 1 个 Mod"),
    "the first scan shows a report",
  );

  // A failed re-check keeps the previous report and says so.
  await page.getByRole("button", { name: "重新检查覆盖", exact: true }).click();
  await page.waitForTimeout(1500);
  const text = (await dialog.innerText()).replace(/\s+/g, " ");
  check(text.includes("已取消覆盖检查。"), "the failure is reported");
  check(
    text.includes("下面仍是上一次检查的结果。"),
    "the panel says the numbers are from the previous check",
  );
  check(
    text.includes("已检查 1 个 Mod"),
    "the previous report is still on screen",
  );
  check(
    text.includes("common/ideas/a.txt"),
    "its evidence list is still usable",
  );
  check(
    await page
      .getByRole("button", { name: "重新检查覆盖", exact: true })
      .isVisible(),
    "the button still says 重新检查覆盖, matching what is shown",
  );
  check(errors.length === 0, "no renderer errors");
  await page.screenshot({
    path: path.join(output, "coverage-kept-report.png"),
  });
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
