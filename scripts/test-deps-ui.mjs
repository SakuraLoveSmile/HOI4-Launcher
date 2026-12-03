// Dependency view and suggested order (roadmap-3 contract 6.4/6.5, mods-safety 4).
//
// The analysis and the ordering algorithm are unit tested; this checks that the panel
// offers the spec's cards, that a fix writes the playset, and that 0.25.2 holds in the
// UI: a declared reference outside the playset is a neutral note, never a problem.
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
    viewport: { width: 1440, height: 960 },
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));

  const mod = (id, name, extra = {}) => ({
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
    category: "mechanics",
    dependencies: [],
    ...extra,
  });
  const state = {
    schemaVersion: 3,
    game: { found: true, directory: "D:\\game", version: "1.19.5.0" },
    paths: { userData: "sandbox", settings: "sandbox/settings.json" },
    mods: [
      // Alpha declares a reference to Beta but loads before it: an order problem.
      mod("workshop:1", "Alpha", { dependencies: ["Beta"] }),
      mod("workshop:2", "Beta", { category: "translation" }),
      // Gamma references a mod that is not in the playset: a neutral note.
      mod("workshop:3", "Gamma", { dependencies: ["Outside"] }),
      mod("workshop:4", "Outside", { dependencies: [] }),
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
      if (patch.playsets) state.settings.playsets = patch.playsets;
      if (patch.activePlaysetId !== undefined)
        state.settings.activePlaysetId = patch.activePlaysetId;
      return structuredClone(state.settings);
    }
    if (name === "getLaunchChanges") return { baseline: null };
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
  await page
    .getByRole("button", { name: /模组管理/ })
    .first()
    .click();
  const panel = page.getByRole("region", { name: "当前播放集", exact: true });
  await panel.waitFor();

  // The pill counts order problems; a declared reference outside the playset is not one.
  const pill = panel.locator(".playset-problems");
  await pill.waitFor();
  check(
    (await pill.innerText()).includes("1 个问题"),
    "the playset header counts order problems only",
  );

  await pill.click();
  const deps = page.getByRole("complementary", {
    name: "依赖与顺序",
    exact: true,
  });
  await deps.waitFor();
  check(
    (await page.locator(".playset-library").count()) === 0,
    "the dependency view hides the mod library",
  );
  check(
    await deps.getByText("Alpha 排在了 Beta 前面", { exact: true }).isVisible(),
    "an order problem names both mods",
  );
  check(
    await deps
      .getByText("Gamma 声明的加载顺序参考 Outside 不在播放集里", {
        exact: true,
      })
      .isVisible(),
    "a declared reference outside the playset is a neutral note",
  );
  check(
    !(await deps.getByText(/缺少/).count()),
    "0.25.2 holds: no missing-prerequisite wording anywhere",
  );

  await page.screenshot({
    path: path.join("test-results", "roadmap-3", "p4a", "deps-view.png"),
    animations: "disabled",
  });

  // Fixing one order problem from its card moves the member behind its reference.
  await deps
    .getByRole("button", { name: "移到 Beta 之后", exact: true })
    .click();
  const fixed = (
    await (
      await page.evaluate(() => window.launcher.getState())
    ).settings.playsets[0].modOrder
  ).join(",");
  check(
    fixed === "workshop:2,workshop:1,workshop:3",
    "the fix card moves the member behind its reference",
  );

  // The suggested-order drawer previews the change before writing anything.
  await page
    .getByRole("button", { name: /模组管理/ })
    .first()
    .click();
  await page
    .getByRole("region", { name: "当前播放集", exact: true })
    .getByRole("button", { name: "播放集操作", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "依赖与顺序", exact: true }).click();
  const depsAgain = page.getByRole("complementary", {
    name: "依赖与顺序",
    exact: true,
  });
  await depsAgain.waitFor();
  await depsAgain
    .getByRole("button", { name: "查看建议顺序", exact: true })
    .click();
  const drawer = page.getByRole("dialog", { name: "建议顺序", exact: true });
  await drawer.waitFor();
  check(
    (await drawer.locator(".deps-drawer__row").count()) === 3,
    "the drawer lists every member",
  );
  const before = (
    await (
      await page.evaluate(() => window.launcher.getState())
    ).settings.playsets[0].modOrder
  ).join(",");
  check(
    before === "workshop:2,workshop:1,workshop:3",
    "opening the drawer writes nothing",
  );

  await page.screenshot({
    path: path.join("test-results", "roadmap-3", "p4a", "suggest-order.png"),
    animations: "disabled",
  });
  await drawer.getByRole("radio", { name: "按类别整理", exact: true }).click();
  await drawer
    .getByRole("button", { name: "应用建议顺序", exact: true })
    .click();
  await drawer.waitFor({ state: "hidden" });
  const after = (
    await (
      await page.evaluate(() => window.launcher.getState())
    ).settings.playsets[0].modOrder
  ).join(",");
  // Category order puts translation last; the reference then pulls Alpha behind Beta.
  check(
    after === "workshop:3,workshop:2,workshop:1",
    "applying writes the suggested order",
  );
  // The fix card left its own toast; the apply adds a second one. Wait for it instead
  // of sampling once, because the save and the toast are two separate async steps.
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll(".ui-undo__item")].some((node) =>
        node.innerText.includes("已按建议顺序调整"),
      ),
    null,
    { timeout: 8000 },
  );
  check(true, "applying reports what changed and offers undo");

  check(errors.length === 0, `no renderer errors: ${errors.join("; ")}`);
  console.log(`Deps UI: ${checks.length} checks passed`);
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
