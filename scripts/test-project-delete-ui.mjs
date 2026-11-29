// Deleting a local project (round 48).
//
// A project publishes a mod into `mod/ironclad_project_<id>/`, and `canDelete` is false
// for any mod carrying a projectId — so the context menu never offered 删除模组 for it.
// The project subsystem had no delete either: once created, a project could not be
// removed from the launcher at all, and its work tree plus snapshots stayed on disk.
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

  const project = {
    id: "11111111-1111-4111-8111-111111111111",
    name: "我的二改",
    modId: "local:ironclad_project_abc.mod",
    workPath: "D:\\storage\\projects\\abc\\work",
    baselineKnown: true,
    upstreamRef: null,
    originRef: null,
    baseSnapshotId: "snap-base",
    snapshots: [],
    history: [],
    updatedAt: new Date().toISOString(),
  };
  let projects = [project];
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
  await page.exposeBinding("fixtureInvoke", (_source, method) => {
    const name = String(method);
    calls.push(name);
    if (name === "getState" || name === "detectGame")
      return structuredClone(state);
    if (name === "getModProjects") return { projects, busy: false };
    if (name === "inspectModProject")
      return { project: projects[0], changes: [], digest: "d", checks: {} };
    if (name === "removeModProject") {
      projects = [];
      return { id: project.id, name: project.name, trashId: "trash-1", state };
    }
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
    "getModProjects",
    "inspectModProject",
    "getModProjectUpstream",
    "createModProject",
    "importModProject",
    "prepareModProjectMerge",
    "openModProject",
    "pinModProject",
    "linkModProject",
    "checkModProjectUpstream",
    "fetchModProjectUpstream",
    "importModProjectCandidate",
    "cancelModProjectUpstream",
    "readModProjectMergeFile",
    "previewModProjectMerge",
    "applyModProjectMerge",
    "checkpointModProject",
    "restoreModProject",
    "exportModProject",
    "removeModProject",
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
    .getByRole("button", { name: /本地项目/ })
    .first()
    .click();
  await page.locator(".project-item").first().click();
  await page.waitForTimeout(1200);
  // 删除此项目 lives on the 历史版本 tab, next to 备份本地项目.
  await page.getByRole("button", { name: "历史版本", exact: true }).click();
  await page.waitForTimeout(900);

  const deleteButton = page.getByRole("button", {
    name: "删除此项目",
    exact: true,
  });
  check(
    await deleteButton.isVisible(),
    "the project detail view offers 删除此项目",
  );
  check(
    await page
      .getByText("仍在播放集中使用时会拒绝删除，请先移出播放集。", {
        exact: true,
      })
      .isVisible(),
    "the button explains the in-use restriction before the press",
  );

  await page.screenshot({
    path: path.join(output, "project-delete-button.png"),
  });
  await deleteButton.click();
  const dialog = page.locator('[role="dialog"]');
  await dialog.waitFor();
  const text = (await dialog.innerText()).replace(/\s+/g, " ").trim();
  check(
    text.includes("已删除的本地模组"),
    "the confirmation says the work tree goes to the recoverable trash",
  );
  check(
    text.includes("项目记录与历史版本将一并移除"),
    "the confirmation says the project record and history are removed",
  );
  check(
    text.includes("建议先备份本地项目"),
    "the confirmation suggests exporting a backup first",
  );
  check(
    (await dialog.locator("button.button.danger").count()) === 1,
    "the confirm button is marked as a dangerous action",
  );

  await dialog.getByRole("button", { name: "删除项目", exact: true }).click();
  await page.waitForTimeout(1500);
  check(
    calls.filter((name) => name === "removeModProject").length === 1,
    "the delete goes through removeModProject exactly once",
  );
  check(
    (await page.locator(".project-item").count()) === 0,
    "the deleted project leaves the list",
  );
  check(
    (await page.getByText("开始维护自己的版本", { exact: true }).count()) === 1,
    "the empty state comes back",
  );
  check(errors.length === 0, "no renderer errors");
  await page.screenshot({ path: path.join(output, "project-deleted.png") });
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
