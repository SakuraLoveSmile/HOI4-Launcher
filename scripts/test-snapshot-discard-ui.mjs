// Discarding an incomplete playset snapshot (round 49).
//
// Measured in round 49: a cancelled capture deliberately keeps its partial directory
// ("未完成内容已保留") — a cancelled copy of a 0.92 GiB library held ~56 MB — and
// nothing could remove it. Enough of them hit the 500-directory cap, where `list()`
// threw and the whole panel became unusable.
import assert from "node:assert/strict";
import path from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chromium } from "playwright";
import { waitForPreview, freePort } from "./preview-server.mjs";

const output = path.join("test-results", "0.30.0");
const checks = [];
const calls = [];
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
  const retained = [
    {
      id: "11111111-1111-4111-8111-111111111111",
      path: "D:\\storage\\playset-snapshots\\11111111-1111-4111-8111-111111111111",
      status: "incomplete",
    },
  ];
  let snapshots = [];
  await page.exposeBinding("fixtureInvoke", (_source, method, args) => {
    const name = String(method);
    calls.push(name);
    if (name === "getState" || name === "detectGame")
      return structuredClone(state);
    if (name === "getPlaysetSnapshots")
      return {
        snapshots: structuredClone(snapshots),
        notices: retained.length
          ? ["部分组合快照未完成或无法核验，原始目录已保留。"]
          : [],
        retainedDirectories: structuredClone(retained),
        truncated: false,
      };
    if (name === "discardPlaysetSnapshot") {
      const index = retained.findIndex((item) => item.id === args?.[0]);
      if (index >= 0) retained.splice(index, 1);
      return { id: args?.[0], discarded: true };
    }
    if (name === "getPlaysetSnapshotProgress")
      return { busy: false, phase: "idle", progress: null, canCancel: false };
    if (name === "openPlaysetSnapshotFolder") return true;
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
    "getPlaysetSnapshots",
    "getPlaysetSnapshotProgress",
    "cancelPlaysetSnapshot",
    "createPlaysetSnapshot",
    "verifyPlaysetSnapshot",
    "restorePlaysetSnapshot",
    "discardPlaysetSnapshot",
    "openPlaysetSnapshotFolder",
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
  await page.getByRole("button", { name: "组合快照", exact: true }).click();
  const dialog = page.locator('[role="dialog"]');
  await dialog.waitFor();
  await page.waitForTimeout(900);

  const summary = dialog.getByText("未完成的快照目录已保留", { exact: true });
  check(await summary.isVisible(), "the incomplete-capture section is shown");
  const hint = await dialog
    .getByText(
      "这些是取消或中断留下的未完成副本，不会出现在快照列表里。可以只删除它们，已保存的快照不受影响。",
      { exact: true },
    )
    .isVisible();
  check(hint, "the section explains what these directories are");

  const discardButton = dialog.getByRole("button", {
    name: "删除此未完成快照",
    exact: true,
  });
  check(
    await discardButton.isVisible(),
    "each retained directory offers 删除此未完成快照",
  );
  await page.screenshot({ path: path.join(output, "snapshot-discard.png") });
  await discardButton.click();
  await page.waitForTimeout(800);

  const confirm = page.locator('[role="dialog"]').last();
  const confirmText = (await confirm.innerText()).replace(/\s+/g, " ").trim();
  check(
    confirmText.includes("删除只会移除这个未完成的副本"),
    "the confirmation says saved snapshots are unaffected",
  );
  check(
    (await confirm.locator("button.button.danger").count()) === 1,
    "the confirm button is a dangerous action",
  );
  await page
    .getByRole("button", { name: "删除未完成快照", exact: true })
    .click();
  await page.waitForTimeout(1200);
  check(
    calls.filter((name) => name === "discardPlaysetSnapshot").length === 1,
    "the discard goes through discardPlaysetSnapshot exactly once",
  );
  check(
    (await dialog
      .getByText("未完成的快照目录已保留", { exact: true })
      .count()) === 0,
    "the section disappears once nothing is retained",
  );
  check(errors.length === 0, "no renderer errors");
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
