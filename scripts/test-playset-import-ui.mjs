// Importing a playset must not create an indistinguishable duplicate (round 44).
//
// Measured in round 44: exporting 自用 and importing the same document back produced
// "自用 / 原版 / 自用"; three imports produced four playsets all called 自用. Importing an
// official set with a clashing name did the same. That is exactly the pair round 42
// removed from the copy and rename dialogs — the import paths simply never checked.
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
      playsets: [
        { id: "mine", name: "自用", modOrder: [], modIds: [] },
        { id: "vanilla", name: "原版", modOrder: [], modIds: [] },
      ],
      activePlaysetId: "mine",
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
  // What the renderer sends: the export of 自用. The fixture backend answers with the
  // free name the real backend would choose.
  const importedName = "自用 (2)";
  await page.exposeBinding("fixtureInvoke", (_source, method) => {
    const name = String(method);
    if (name === "getState" || name === "detectGame")
      return structuredClone(state);
    if (name === "importPlayset") {
      state.settings.playsets = [
        ...state.settings.playsets,
        {
          id: "playset-imported",
          name: importedName,
          modOrder: [],
          modIds: [],
          origin: "file",
        },
      ];
      state.settings.activePlaysetId = "playset-imported";
      return structuredClone(state);
    }
    if (name === "saveSettings") return structuredClone(state.settings);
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
    if (name === "getOfficialPlaysets") return { playsets: [], warnings: [] };
    return null;
  });
  const api = [
    "getState",
    "detectGame",
    "importPlayset",
    "importPlaysetFile",
    "importOfficialPlaysets",
    "getOfficialPlaysets",
    "exportPlayset",
    "saveSettings",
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
    "copyText",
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
  await page.getByRole("button", { name: "导入 JSON", exact: true }).click();
  const dialog = page.locator('[role="dialog"]');
  await dialog.waitFor();
  await page.getByLabel("播放集 JSON", { exact: true }).fill(
    JSON.stringify(
      {
        game: "hoi4",
        name: "自用",
        mods: [
          { displayName: "Pack", steamId: "8001", position: 0, enabled: true },
        ],
      },
      null,
      2,
    ),
  );
  await dialog.locator('button[type="submit"]').click();
  await page.waitForTimeout(1500);

  const result = await page.evaluate(() => {
    const toast = document.querySelector('[role="status"]');
    const select = document.querySelector("#active-playset");
    return {
      toast: toast ? toast.textContent.replace(/\s+/g, " ").trim() : null,
      options: [...(select?.options ?? [])].map((node) => node.textContent),
      active: select ? select.options[select.selectedIndex]?.text : null,
    };
  });
  check(
    new Set(result.options).size === result.options.length,
    `importing does not create a duplicate name (got ${JSON.stringify(result.options)})`,
  );
  check(
    result.active === importedName,
    `the imported playset becomes active under its new name (got "${result.active}")`,
  );
  check(
    result.toast === "已导入为「自用 (2)」，因为已有同名播放集。",
    `the toast explains the rename (got "${result.toast}")`,
  );
  check(errors.length === 0, "no renderer errors");

  await page.screenshot({
    path: path.join(output, "playset-import-renamed.png"),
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
