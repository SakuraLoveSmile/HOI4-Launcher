// The DLC page's empty state (round 45).
//
// Measured in round 45: with every DLC enabled, pressing 已停用 left the grid empty and
// the message said "配置游戏目录并完成 Steam 下载后，刷新本地资料" — advice that cannot
// help when the game directory is configured and the filter is simply empty. The mod
// library got this fixed in round 41 (name the culprit filter, offer 清除筛选); the DLC
// page had the same two-dimension filter and none of the treatment.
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
    dlc: {
      items: [
        {
          id: "dlc/dlc001.dlc",
          name: "Together for Victory",
          installed: true,
          enabled: true,
        },
        {
          id: "dlc/dlc002.dlc",
          name: "Death or Dishonor",
          installed: true,
          enabled: true,
        },
        {
          id: "dlc/dlc003.dlc",
          name: "Waking the Tiger",
          installed: false,
          enabled: true,
        },
        {
          id: "dlc/dlc004.dlc",
          name: "Man the Guns",
          installed: true,
          enabled: true,
        },
      ],
      disabledIds: [],
    },
    warnings: [],
    settings: {
      gameDirectory: "D:\\game",
      launchMode: "normal",
      playsets: [
        {
          id: "pinned",
          name: "自用",
          modOrder: [],
          modIds: [],
          disabledDlcIds: [],
        },
      ],
      activePlaysetId: "pinned",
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
  await page.exposeBinding("fixtureInvoke", (_source, method) => {
    const name = String(method);
    if (name === "getState" || name === "detectGame")
      return structuredClone(state);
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
    .getByRole("button", { name: /DLC 管理/ })
    .first()
    .click();
  await page.locator(".dlc-grid, main .empty-state").first().waitFor();

  const read = () =>
    page.evaluate(() => {
      const main = document.querySelector("main");
      return {
        empty:
          main
            .querySelector(".empty-state")
            ?.innerText.replace(/\s+/g, " ")
            .trim() ?? null,
        cards: [...main.querySelectorAll(".dlc-card")].length,
      };
    });

  // 已停用 with nothing disabled: the grid empties for a filter reason.
  await page.getByRole("button", { name: "已停用", exact: true }).click();
  await page.waitForTimeout(900);
  const filtered = await read();
  check(filtered.cards === 0, "the 已停用 filter empties the grid");
  check(
    filtered.empty.includes("DLC 筛选"),
    `the message names the DLC filter (got "${filtered.empty}")`,
  );
  check(
    !filtered.empty.includes("配置游戏目录"),
    "it no longer tells the user to configure a directory that is already configured",
  );
  check(
    filtered.empty.includes("清除筛选"),
    "the empty state offers a way out",
  );

  // Capture the empty state while it is on screen.
  await page.screenshot({ path: path.join(output, "dlc-empty-state.png") });

  // The button restores the grid.
  await page
    .locator("main .empty-state button", { hasText: "清除筛选" })
    .click();
  await page.waitForTimeout(1200);
  const restored = await read();
  check(restored.cards === 4, "清除筛选 brings the DLC list back");
  check(restored.empty === null, "the empty state disappears");

  // A search that matches nothing names the search box, not the tab filter.
  await page.getByLabel("搜索 DLC", { exact: true }).fill("zzzz");
  await page.waitForTimeout(900);
  const searched = await read();
  check(
    searched.empty.includes("搜索关键词"),
    `a search-caused empty list names the search box (got "${searched.empty}")`,
  );
  check(
    searched.empty.includes("清除筛选"),
    "the search-caused empty state also offers a way out",
  );
  await page
    .locator("main .empty-state button", { hasText: "清除筛选" })
    .click();
  await page.waitForTimeout(1000);
  const cleared = await read();
  check(cleared.cards === 4, "clearing the search restores the list");
  check(
    (await page.getByLabel("搜索 DLC", { exact: true }).inputValue()) === "",
    "clearing also empties the search box",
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
