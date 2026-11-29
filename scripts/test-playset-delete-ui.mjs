// Playset deletion must not silently change the loadout (round 43).
//
// Measured in round 43: deleting the active playset 自用 (3 enabled mods) switched the
// active selection to 原版 (0 mods). The delete dialog listed what disappears but never
// named the successor, and the toast said only "播放集已删除". The next press of
// 启动游戏 would silently load a different loadout.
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

  const mod = (id, name) => ({
    id,
    name,
    originalName: "",
    source: "workshop",
    available: true,
    remoteId: id.split(":")[1],
    contentPath: `D:\\game\\${id}`,
    descriptorPath: `D:\\game\\${id}.mod`,
    supportedVersion: "1.19.*",
    compatibility: "compatible",
    tags: [],
  });
  const state = {
    schemaVersion: 3,
    game: { found: true, directory: "D:\\game", version: "1.19.5.0" },
    paths: { userData: "sandbox", settings: "sandbox/settings.json" },
    mods: [
      mod("workshop:1", "Alpha"),
      mod("workshop:2", "Beta"),
      mod("workshop:3", "Gamma"),
    ],
    dlc: { items: [], disabledIds: [] },
    warnings: [],
    settings: {
      gameDirectory: "D:\\game",
      launchMode: "normal",
      playsets: [
        { id: "vanilla", name: "原版", modOrder: [], modIds: [] },
        {
          id: "mine",
          name: "自用",
          modOrder: ["workshop:1", "workshop:2", "workshop:3"],
          modIds: ["workshop:1", "workshop:2", "workshop:3"],
        },
        { id: "eight", name: "八抗", modOrder: ["workshop:9"], modIds: [] },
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
  await page.exposeBinding("fixtureInvoke", (_source, method, args) => {
    const name = String(method);
    if (name === "getState" || name === "detectGame")
      return structuredClone(state);
    if (name === "saveSettings") {
      const patch = args?.[0] ?? {};
      if (patch.playsets) state.settings.playsets = patch.playsets;
      if (patch.activePlaysetId !== undefined)
        state.settings.activePlaysetId = patch.activePlaysetId;
      return structuredClone(state.settings);
    }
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
  await page.locator("#active-playset").waitFor();

  // The active playset is 自用; 原版 is first in the list, so it is the successor.
  await page
    .getByRole("button", { name: "删除当前播放集", exact: true })
    .click();
  const dialog = page.locator('[role="dialog"]');
  await dialog.waitFor();
  const dialogText = (await dialog.innerText()).replace(/\s+/g, " ").trim();
  check(
    dialogText.includes("删除后会自动切换到「原版」（0 个启用模组）"),
    "the delete dialog names the playset that becomes active",
  );
  check(
    dialogText.includes("本播放集的 3 个模组及其顺序会一并删除"),
    "the dialog still lists what disappears",
  );

  await page.getByRole("button", { name: "删除播放集", exact: true }).click();
  await page.waitForTimeout(1800);
  const toast = await page.evaluate(() => {
    const node = document.querySelector('[role="status"]');
    return node ? node.textContent.replace(/\s+/g, " ").trim() : null;
  });
  check(
    toast === "播放集已删除，当前使用「原版」",
    `the toast names the new active playset (got "${toast}")`,
  );
  const selected = await page.evaluate(() => {
    const select = document.querySelector("#active-playset");
    return select.options[select.selectedIndex]?.text ?? null;
  });
  check(
    selected === "原版",
    `the selection matches what the dialog promised (got "${selected}")`,
  );
  check(errors.length === 0, "no renderer errors");

  await page.screenshot({
    path: path.join(output, "playset-delete-successor.png"),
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
