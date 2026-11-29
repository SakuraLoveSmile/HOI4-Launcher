// Playset names must stay distinguishable (round 42).
//
// Two ways used to create two playsets that could not be told apart:
//   - 复制当前播放集 prefilled the dialog with the SAME name, so pressing 创建播放集
//     straight away produced "默认预设 / 原版 / 默认预设";
//   - 重命名当前播放集 accepted a name that already existed ("原版 / 原版").
// The dropdown, the overview card and the launch summary all identify a playset by its
// name, so duplicates make them indistinguishable. Nothing rejected either.
import assert from "node:assert/strict";
import path from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chromium } from "playwright";
import { waitForPreview, freePort } from "./preview-server.mjs";

const output = path.join("test-results", "0.30.0");
const checks = [];
const writes = [];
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
    mods: [mod("workshop:1", "Alpha"), mod("workshop:2", "Beta")],
    dlc: { items: [], disabledIds: [] },
    warnings: [],
    settings: {
      gameDirectory: "D:\\game",
      launchMode: "normal",
      playsets: [
        {
          id: "a",
          name: "默认预设",
          modOrder: ["workshop:1"],
          modIds: ["workshop:1"],
        },
        { id: "b", name: "原版", modOrder: [], modIds: [] },
      ],
      activePlaysetId: "a",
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
      writes.push((patch.playsets || []).map((item) => item.name));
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

  const options = () =>
    page.evaluate(() =>
      [...document.querySelectorAll("#active-playset option")].map(
        (node) => node.textContent,
      ),
    );
  const saveDisabled = (label) =>
    page.getByRole("button", { name: label, exact: true }).isDisabled();
  const notice = () =>
    page.evaluate(() => {
      const node = document.querySelector('[role="alert"]');
      return node ? node.textContent.replace(/\s+/g, " ").trim() : null;
    });

  // 1) Copying proposes a free name, so one press cannot create a duplicate.
  await page
    .getByRole("button", { name: "复制当前播放集", exact: true })
    .click();
  await page.locator("#playset-name").waitFor();
  const proposed = await page.locator("#playset-name").inputValue();
  check(
    proposed === "默认预设 (2)",
    `copy proposes a free name (got "${proposed}")`,
  );
  check(
    (await saveDisabled("创建播放集")) === false,
    "the proposed copy name is immediately usable",
  );
  await page.getByRole("button", { name: "创建播放集", exact: true }).click();
  await page.waitForTimeout(1200);
  const afterCopy = await options();
  check(
    new Set(afterCopy).size === afterCopy.length,
    "copying does not produce two identically named playsets",
  );
  check(
    afterCopy.includes("默认预设 (2)"),
    "the copy appears under the proposed name",
  );
  check(writes.length === 1, "copying wrote exactly once");

  // 2) Renaming to a name that is already taken is refused, in the dialog.
  await page
    .getByRole("button", { name: "重命名当前播放集", exact: true })
    .click();
  await page.locator("#playset-name").waitFor();
  await page.locator("#playset-name").fill("原版");
  await page.waitForTimeout(500);
  check(
    (await saveDisabled("保存名称")) === true,
    "renaming to an existing name disables the save button",
  );
  const blocked = await notice();
  check(
    blocked === "已有同名播放集「原版」，请换一个名称。",
    `the dialog explains why (got "${blocked}")`,
  );
  check(writes.length === 1, "the refused rename wrote nothing");

  // 3) Renaming to the playset's own name is not a duplicate.
  await page.locator("#playset-name").fill("默认预设 (2)");
  await page.waitForTimeout(500);
  check(
    (await saveDisabled("保存名称")) === false,
    "renaming a playset to its own name stays allowed",
  );
  check((await notice()) === null, "no warning when the name is its own");

  // 4) Creating with an existing name is refused too.
  await page.getByRole("button", { name: "取消", exact: true }).click();
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: "新建播放集", exact: true }).click();
  await page.locator("#playset-name").waitFor();
  await page.locator("#playset-name").fill("默认预设");
  await page.waitForTimeout(500);
  check(
    (await saveDisabled("创建播放集")) === true,
    "creating a playset with an existing name is refused",
  );
  check(writes.length === 1, "the refused create wrote nothing");

  await page.screenshot({
    path: path.join(output, "playset-duplicate-name.png"),
  });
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
    JSON.stringify(
      { ok: false, error: String(error), checks, writes },
      null,
      2,
    ),
  );
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => {});
  server?.kill();
  if (server) await once(server, "exit").catch(() => {});
}
