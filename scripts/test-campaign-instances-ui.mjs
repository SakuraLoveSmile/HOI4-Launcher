// Switching to another version instance used to empty the campaign list with no
// explanation (round 47): the records were skipped by a bare `continue`, so a user who
// had just bound two campaigns saw "当前版本暂无战役档案".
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
        {
          id: "old",
          name: "旧版本",
          isolated: true,
          gameDirectory: "D:\\game-old",
        },
      ],
      activeGameInstanceId: "old",
    },
    continueGame: { available: false, reason: "" },
    launchBlockedReason: "",
    launchStatus: { running: false, pid: null, lastExitCode: null },
  };
  // The backend reports zero campaigns plus two belonging to another instance.
  let otherInstances = 2;
  await page.exposeBinding("fixtureInvoke", (_source, method) => {
    const name = String(method);
    if (name === "getState" || name === "detectGame")
      return structuredClone(state);
    if (name === "getCampaigns")
      return { campaigns: [], notices: [], otherInstances };
    if (name === "getCampaignProgress")
      return { busy: false, progress: null, canCancel: false };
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
    if (name === "bindCampaign") return null;
    return null;
  });
  const api = [
    "getState",
    "detectGame",
    "getCampaigns",
    "getCampaignProgress",
    "cancelCampaignCheck",
    "bindCampaign",
    "reviewCampaign",
    "openCampaignFolder",
    "updateCampaign",
    "backupCampaign",
    "restoreCampaignBackup",
    "acceptCampaignEnvironment",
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
    .getByRole("button", { name: /战役档案/ })
    .first()
    .click();
  await page.locator(".performance-empty").waitFor();

  const empty = await page.evaluate(() => {
    const node = document.querySelector(".performance-empty");
    return node ? node.innerText.replace(/\s+/g, " ").trim() : null;
  });
  check(
    empty.includes("当前版本暂无战役档案"),
    "the empty heading is unchanged",
  );
  check(
    empty.includes("另有 2 个战役档案属于其他版本实例"),
    `the empty state says where the records went (got "${empty}")`,
  );
  check(
    empty.includes("切回对应版本即可查看"),
    "it also tells the user what to do",
  );
  check(
    !empty.includes("选择 save games 目录中的存档"),
    "it no longer suggests binding a save when records exist elsewhere",
  );
  await page.screenshot({
    path: path.join(output, "campaign-other-instance.png"),
  });

  // When nothing belongs to another instance, the original copy stays. The empty state
  // has no refresh button of its own, so reload the page for the second case.
  otherInstances = 0;
  await page.reload();
  await page.waitForSelector("main", { timeout: 60000 });
  await page
    .getByRole("button", { name: /战役档案/ })
    .first()
    .click();
  await page.locator(".performance-empty").waitFor();
  const plain = await page.evaluate(() => {
    const node = document.querySelector(".performance-empty");
    return node ? node.innerText.replace(/\s+/g, " ").trim() : null;
  });
  check(
    plain.includes("选择 save games 目录中的存档"),
    `a genuinely empty list keeps the original advice (got "${plain}")`,
  );
  check(
    !plain.includes("其他版本实例"),
    "it does not mention other versions when there are none",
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
