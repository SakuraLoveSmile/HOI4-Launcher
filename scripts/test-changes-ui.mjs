// "Since the last launch" (roadmap-3 contract 6.2, mods-safety 3).
//
// The comparison itself is unit tested in tests/launch-changes.test.cjs; this checks the
// three things only a browser can: the status line turns into the entry point, the
// overlay lists every kind in the spec's order, and restoring writes the recorded
// playset back and puts the status line back to 游戏已就绪.
import assert from "node:assert/strict";
import path from "node:path";
import { spawn } from "node:child_process";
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
  server.stdout.on("data", (data) => (log += data));
  server.stderr.on("data", (data) => (log += data));
  await waitForPreview({ server, getLog: () => log, origin });

  browser = await chromium.launch({
    channel: process.env.TEST_BROWSER_CHANNEL || "msedge",
    headless: true,
  });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));

  const mod = (id, name) => ({
    id,
    name,
    originalName: name,
    source: "workshop",
    available: true,
    remoteId: id.split(":")[1],
    contentPath: `D:\\game\\${id}`,
    descriptorPath: `D:\\game\\${id}.mod`,
    supportedVersion: "1.19.*",
    compatibility: "compatible",
    tags: [],
  });
  const members = [
    {
      id: "workshop:1",
      name: "Alpha",
      source: "workshop",
      enabled: true,
      stamp: "fs:1:2:3",
    },
    {
      id: "workshop:2",
      name: "Beta",
      source: "workshop",
      enabled: true,
      stamp: "fs:4:5:6",
    },
    {
      id: "workshop:3",
      name: "Gamma",
      source: "workshop",
      enabled: true,
      stamp: "fs:7:8:9",
    },
  ];
  const baselineRecord = {
    id: "record-1",
    startedAt: "2026-01-20T19:30:00.000Z",
    playsetName: "自用",
    exit: { status: "exited", code: 0, crashed: false },
    members,
  };
  const changes = {
    baseline: {
      recordId: "record-1",
      startedAt: "2026-01-20T19:30:00.000Z",
      playsetName: "自用",
      exit: { status: "exited", code: 0, crashed: false },
    },
    items: [
      { kind: "added", name: "Delta", enabled: true },
      { kind: "removed", name: "Epsilon", previousPosition: 2 },
      { kind: "moved", name: "Zeta", before: "Alpha" },
      { kind: "disabled", name: "Eta" },
      { kind: "enabled", name: "Theta" },
      { kind: "updated", name: "Iota", source: "workshop", updatedAt: 1 },
      { kind: "dlc", enabledCount: 1, disabledCount: 1 },
      { kind: "game", from: "1.19.5.0", to: "1.19.6.0" },
      { kind: "mode", to: "debug" },
    ],
    restore: {
      modOrder: ["workshop:1"],
      modIds: ["workshop:1"],
      disabledDlcIds: null,
      skippedNames: [],
    },
  };
  let restored = false;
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
        {
          id: "mine",
          name: "自用",
          modOrder: ["workshop:1", "workshop:2", "workshop:3"],
          modIds: ["workshop:1", "workshop:2", "workshop:3"],
          modReferences: [],
          disabledDlcIds: null,
          unmappedDlcIds: [],
        },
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
      if (patch.playsets) {
        state.settings.playsets = patch.playsets;
        restored = true;
      }
      if (patch.activePlaysetId !== undefined)
        state.settings.activePlaysetId = patch.activePlaysetId;
      return structuredClone(state.settings);
    }
    if (name === "getLaunchChanges") {
      if (restored)
        return {
          baseline: changes.baseline,
          items: [],
          restore: null,
        };
      return structuredClone(changes);
    }
    if (name === "getLaunchRecords") return [structuredClone(baselineRecord)];
    if (name === "getNews") return { items: [], error: "" };
    if (name === "getLauncherUpdate")
      return { status: "idle", currentVersion: "0.33.0", canInstall: false };
    if (name === "getDisplays") return { displays: [], modes: {} };
    if (name === "getSteamState")
      return { connected: false, account: null, items: [] };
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
    "getLaunchChanges",
    "getLaunchRecords",
    "getNews",
    "getLauncherUpdate",
    "getDisplays",
    "getSteamState",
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

  const dock = page.getByRole("region", { name: "启动游戏", exact: true });
  const status = dock.locator(".dock__status--changes");
  await status.waitFor();
  check(
    (await status.innerText()).includes("自上次启动以来 9 处变化"),
    "the status line counts what changed since the last launch",
  );
  check(
    (await status.getAttribute("aria-expanded")) === "false",
    "the status line starts collapsed",
  );

  await status.click();
  const dialog = page.getByRole("dialog", {
    name: "自上次启动以来",
    exact: true,
  });
  await dialog.waitFor();
  check(
    (await dialog.locator(".changes__item").count()) === 9,
    "the overlay lists every change",
  );
  const kinds = await dialog.locator(".changes__title").allTextContents();
  check(
    kinds[0].includes("新增 Delta") &&
      kinds[1].includes("移除 Epsilon") &&
      kinds[2].includes("调整了 Zeta") &&
      kinds[3].includes("停用 Eta") &&
      kinds[4].includes("启用 Theta") &&
      kinds[8].includes("调试模式"),
    "the rows follow the spec's order and wording",
  );
  check(
    await dialog
      .getByText("上次启动时排在第 2 位", { exact: true })
      .isVisible(),
    "a removed mod keeps its old position",
  );

  await page.screenshot({
    path: path.join("test-results", "roadmap-3", "p4a", "changes-overlay.png"),
    animations: "disabled",
  });
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  check(true, "Esc closes the overlay");

  await status.click();
  await dialog.waitFor();
  await dialog.getByRole("button", { name: "还原播放集", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await page
    .locator(".ui-undo__item")
    .getByText("已还原到上次启动时的播放集", { exact: true })
    .waitFor();
  check(restored, "restoring writes the recorded playset back");
  await page.waitForFunction(
    () => !document.querySelector(".dock__status--changes"),
  );
  check(
    (await dock.innerText()).includes("游戏已就绪"),
    "after restoring, the status line is back to 游戏已就绪",
  );

  check(errors.length === 0, `no renderer errors: ${errors.join("; ")}`);
  console.log(`Changes UI: ${checks.length} checks passed`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await browser?.close();
    server?.kill();
    assert.ok(checks.every((item) => item.ok));
    if (process.exitCode) console.error("failed checks:", checks);
  });
