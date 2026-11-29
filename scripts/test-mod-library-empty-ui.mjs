// Mod library empty state (round 41).
//
// The library is emptied by three independent filters: the name search, the source tab
// and the status select. Measured in round 41, the empty state always said
//   "试试其他名称，或切换模组来源。"
// which is wrong when the status select is what hides every row (retyping the name or
// switching source cannot bring a row back), and offered no way to recover from where
// the message is.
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

  const mod = (id, source, available, name) => ({
    id,
    name,
    originalName: "",
    source,
    available,
    remoteId: id.split(":")[1],
    contentPath: `D:\\game\\${id}`,
    descriptorPath: `D:\\game\\${id}.mod`,
    supportedVersion: "1.19.*",
    compatibility: "compatible",
    tags: [],
    canDelete: source === "local",
  });
  const mods = [
    ...Array.from({ length: 10 }, (_, index) =>
      mod(`workshop:${8000 + index}`, "workshop", true, `Alpha ${index}`),
    ),
    ...Array.from({ length: 6 }, (_, index) =>
      mod(`local:${7000 + index}`, "local", true, `Local ${index}`),
    ),
  ];
  const state = {
    schemaVersion: 3,
    game: { found: true, directory: "D:\\game", version: "1.19.5.0" },
    paths: { userData: "sandbox", settings: "sandbox/settings.json" },
    mods,
    dlc: { items: [], disabledIds: [] },
    warnings: [],
    settings: {
      gameDirectory: "D:\\game",
      launchMode: "normal",
      playsets: [{ id: "default", name: "默认预设", modOrder: [], modIds: [] }],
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
  await page.exposeBinding("fixtureInvoke", (_source, method, args) => {
    const name = String(method);
    if (name === "getState" || name === "detectGame")
      return structuredClone(state);
    if (name === "saveSettings") {
      const patch = args?.[0] ?? {};
      if (patch.playsets) state.settings.playsets = patch.playsets;
      return structuredClone(state);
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
  await page.locator(".playset-library").waitFor();

  const read = () =>
    page.evaluate(() => {
      const library = document.querySelector(".playset-library");
      return {
        summary: library
          .querySelector(".playset-list-summary span")
          ?.textContent.replace(/\s+/g, " ")
          .trim(),
        emptyText:
          library
            .querySelector(".empty-state")
            ?.innerText.replace(/\s+/g, " ")
            .trim() ?? null,
        rows: library.querySelectorAll(".mod-row").length,
        resetButtons: [...library.querySelectorAll(".empty-state button")].map(
          (node) => node.textContent.replace(/\s+/g, " ").trim(),
        ),
        sourceSelected: library
          .querySelector(".source-tabs button.selected")
          ?.textContent.trim(),
        statusValue: library.querySelector("select")?.value,
      };
    });

  const sourceTab = (name) =>
    page.locator(".playset-library .source-tabs button", { hasText: name });
  const status = page.getByLabel("模组状态筛选", { exact: true });

  // The status select alone empties the list: no missing files in this fixture.
  await status.selectOption("unavailable");
  await page.waitForTimeout(900);
  const statusOnly = await read();
  check(
    statusOnly.emptyText.includes("模组状态"),
    "an empty list caused by the status select names 模组状态",
  );
  check(
    !statusOnly.emptyText.includes("切换模组来源"),
    "the old generic advice (switch the source tab) is gone",
  );
  check(
    statusOnly.resetButtons.includes("清除筛选"),
    "the empty state offers a way to clear the filters",
  );

  // The source tab alone empties the list: no Paradox mods in this fixture.
  await status.selectOption("all");
  await page.waitForTimeout(600);
  await sourceTab("Paradox Mods").click();
  await page.waitForTimeout(900);
  const sourceOnly = await read();
  check(
    sourceOnly.emptyText.includes("模组来源"),
    "an empty list caused by the source tab names 模组来源",
  );

  // Clearing from the empty state restores the rows and resets both controls.
  await page
    .locator(".playset-library .empty-state button", { hasText: "清除筛选" })
    .click();
  await page.waitForTimeout(1200);
  const afterReset = await read();
  check(afterReset.rows === 16, "clearing the filters brings every row back");
  check(
    afterReset.sourceSelected === "全部模组" &&
      afterReset.statusValue === "all",
    "clearing the filters resets the source tab and the status select",
  );
  check(
    afterReset.emptyText === null,
    "the empty state disappears after clearing",
  );

  // Several filters at once: the responsible one is named, not every active one.
  await sourceTab("创意工坊").click();
  await status.selectOption("enabled");
  await page.waitForTimeout(900);
  const combined = await read();
  check(
    combined.emptyText.includes("模组状态"),
    "with several filters, the one that would restore rows is named",
  );

  await page.screenshot({
    path: path.join(output, "mod-library-empty-state.png"),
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
    JSON.stringify({ ok: false, error: String(error), checks }, null, 2),
  );
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => {});
  server?.kill();
  if (server) await once(server, "exit").catch(() => {});
}
