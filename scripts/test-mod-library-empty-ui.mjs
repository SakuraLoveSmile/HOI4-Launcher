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
    if (name === "getLauncherUpdate")
      return { status: "idle", currentVersion: "0.30.0", canInstall: false };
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
          .querySelector('.ui-segmented__item[aria-pressed="true"]')
          ?.textContent.trim(),
        statusValue: library.querySelector("select")?.value,
      };
    });

  const sourceTab = (name) =>
    page.locator(".playset-library .ui-segmented__item", { hasText: name });
  const status = page.getByLabel("模组状态");
  const librarySearch = page.getByRole("textbox", {
    name: "搜索模组库",
    exact: true,
  });

  // The name search alone empties the list, and the empty state has to name the
  // filter that is actually responsible.
  await librarySearch.fill("zzz-no-such-mod");
  await page.waitForTimeout(900);
  const searchOnly = await read();
  check(
    searchOnly.emptyText.includes("名称搜索"),
    "an empty list caused by the search names 名称搜索",
  );
  check(
    !searchOnly.emptyText.includes("切换模组来源"),
    "the old generic advice (switch the source tab) is gone",
  );
  check(
    searchOnly.resetButtons.includes("清除筛选"),
    "the empty state offers a way to clear the filters",
  );

  // Clearing from the empty state restores the rows and resets both controls.
  await page
    .locator(".playset-library .empty-state button", { hasText: "清除筛选" })
    .click();
  await page.waitForTimeout(1200);
  const afterReset = await read();
  check(afterReset.rows === 16, "clearing the filters brings every row back");
  check(
    (await librarySearch.inputValue()) === "",
    "clearing the filters empties the search box",
  );
  check(
    afterReset.sourceSelected === "全部" && afterReset.statusValue === "all",
    "clearing the filters resets the source tab and the status select",
  );
  check(
    afterReset.emptyText === null,
    "the empty state disappears after clearing",
  );

  // Several filters at once: the responsible one is named, not every active one.
  await sourceTab("Steam 工坊").click();
  await status.selectOption("in");
  await page.waitForTimeout(900);
  const combined = await read();
  check(
    /模组状态|模组来源/.test(combined.emptyText || ""),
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
