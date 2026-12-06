// Undo instead of asking first (roadmap-3 contract 5, mods-safety 2).
//
// Two things this checks that unit tests cannot: the toast the user actually sees, and
// that clicking 撤销 restores the members the playset had before the click. It also
// covers the rule that makes the toast trustworthy: a later write to the same playset
// removes it, because it no longer describes what undo would restore.
import assert from "node:assert/strict";
import path from "node:path";
import { spawn } from "node:child_process";
import { chromium } from "playwright";
import { waitForPreview, freePort } from "./preview-server.mjs";

const output = path.join("test-results", "roadmap-3", "p4a");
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
        },
        { id: "other", name: "别的", modOrder: [], modIds: [] },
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
    if (name === "getLauncherUpdate")
      return { status: "idle", currentVersion: "0.33.0", canInstall: false };
    if (name === "getDisplays") return { displays: [], modes: {} };
    if (name === "getSteamState")
      return { connected: false, account: null, items: [] };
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
    "getLauncherUpdate",
    "getDisplays",
    "getSteamState",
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
  const panel = page.getByRole("region", { name: "当前播放集", exact: true });
  await panel.waitFor();
  const rows = () => panel.locator(".mods-row").count();
  check((await rows()) === 3, "the playset starts with three members");

  const toast = page.locator(".ui-undo__item");

  // 1. Removing a member no longer asks; it reports and can be undone.
  await page
    .getByRole("button", { name: "从播放集移除 Alpha", exact: true })
    .click();
  await toast.waitFor();
  check(
    (await toast.innerText()).includes("已从播放集移除 Alpha"),
    "removing a member reports what happened",
  );
  check((await rows()) === 2, "the member is gone from the playset");
  await toast.getByRole("button", { name: "撤销", exact: true }).click();
  await page.waitForFunction(
    () => document.querySelectorAll(".playset-members .mods-row").length === 3,
  );
  check((await rows()) === 3, "undo puts the member back");

  // 2. Disabling everything applies at once and says how many it disabled.
  await page
    .getByRole("button", { name: "全部停用（3）", exact: true })
    .click();
  await toast.waitFor();
  check(
    (await toast.innerText()).includes("已停用全部 3 个模组"),
    "disabling everything reports the count",
  );
  check(
    (await page.locator(".playset-confirm").count()) === 0,
    "disabling everything no longer asks inline first",
  );
  await toast.getByRole("button", { name: "撤销", exact: true }).click();
  await page.waitForFunction(
    () =>
      document.querySelectorAll(
        '.playset-members .mods-row [role="switch"][aria-checked="true"]',
      ).length === 3,
  );
  check(true, "undo re-enables every member");

  // 3. A later write to the same playset drops the toast: it would restore a state the
  //    user has already moved on from.
  await page
    .getByRole("button", { name: "从播放集移除 Beta", exact: true })
    .click();
  await toast.waitFor();
  await panel.getByRole("switch").first().click();
  await page.waitForFunction(
    () => document.querySelectorAll(".ui-undo__item").length === 0,
  );
  check(true, "a later write to the playset removes the stale toast");

  // 3b. Switching the active playset also drops playset-scoped records, even when the
  // switch comes from the dock rather than a page save.
  await page
    .getByRole("button", { name: "从播放集移除 Gamma", exact: true })
    .click();
  await toast.waitFor();
  await page
    .locator('select[data-dock-select="playset"]')
    .selectOption("other");
  await page.waitForFunction(
    () => document.querySelectorAll(".ui-undo__item").length === 0,
  );
  check(true, "switching playsets removes playset undo records");
  await page
    .locator('select[data-dock-select="playset"]')
    .selectOption("mine");

  // 4. Ctrl+Z with nothing to undo says so instead of doing something surprising.
  await page.keyboard.press("Control+z");
  await page.getByRole("alert").waitFor();
  check(
    (await page.getByRole("alert").innerText()).includes("没有可以撤销的操作"),
    "Ctrl+Z explains when there is nothing to undo",
  );

  check(errors.length === 0, `no renderer errors: ${errors.join("; ")}`);
  console.log(`Undo UI: ${checks.length} checks passed`);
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
