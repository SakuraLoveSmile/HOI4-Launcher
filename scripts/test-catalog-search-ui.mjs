// Paradox Mods catalogue search behaviour (round 39).
//
// The box is submit-based on purpose: typing must not fire one query per key. But two
// interactions used to disagree with it:
//   - after searching "kaiser", typing "rome" and then changing the SORT or the PAGE
//     issued a request for "kaiser" while the box showed "rome" — the results and the
//     box disagreed with no indication;
//   - the same typing could look "applied" because nothing marked it as pending.
//
// Now any re-query applies the visible text (and a changed query resets the page), and
// while unapplied text sits in the box the panel says so.
import assert from "node:assert/strict";
import path from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chromium } from "playwright";
import { waitForPreview, freePort } from "./preview-server.mjs";

const output = path.join("test-results", "0.30.0");
const checks = [];
const queries = [];
let browser, server;

function check(condition, label) {
  checks.push({ label, ok: Boolean(condition) });
  if (!condition) throw new Error(label);
}

async function until(predicate, label = "fixture did not settle") {
  const deadline = Date.now() + 20000;
  while (!(await predicate())) {
    if (Date.now() > deadline) throw new Error(label);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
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
    viewport: { width: 1320, height: 1000 },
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
  await page.exposeBinding("fixtureInvoke", (_source, method, args) => {
    const name = String(method);
    if (name === "getState" || name === "detectGame")
      return structuredClone(state);
    if (name === "searchModCatalog") {
      const request = args?.[0] ?? {};
      queries.push({ ...request });
      return {
        items: Array.from({ length: 9 }, (_, index) => ({
          id: String(1000 + index),
          name: `q=${request.query || "-"} s=${request.sort} p${request.page} #${index}`,
          author: "probe",
          description: "fixture",
          requiredVersion: "1.19.*",
          thumbnailUrl: null,
        })),
        totalCount: 40,
        totalPages: 5,
        page: request.page ?? 0,
        source: "online",
        fetchedAt: new Date().toISOString(),
      };
    }
    if (name === "getPdxSubscriptions") return { accountId: null, items: [] };
    if (name === "getPdxDownloads" || name === "getPdxDownloadsState")
      return { job: null, installations: [], bytesPerSecond: 0 };
    if (name === "getSteamState")
      return { connected: false, account: null, items: [] };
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
    if (name === "saveSettings") return structuredClone(state);
    return null;
  });
  const api = [
    "getState",
    "detectGame",
    "searchModCatalog",
    "getPdxSubscriptions",
    "getPdxDownloads",
    "getPdxDownloadsState",
    "downloadPdxMod",
    "subscribePdxMod",
    "openModPage",
    "getSteamState",
    "getNews",
    "getPdxStorageState",
    "getLauncherUpdate",
    "getDisplays",
    "saveSettings",
    "launchGame",
    "getLaunchStatus",
    "openLink",
    "getPdxStorage",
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
  await page.getByRole("button", { name: "发现模组", exact: true }).click();
  const search = page.getByLabel("搜索在线模组", { exact: true });
  await search.waitFor();
  await until(() => queries.length > 0);

  const hint = () =>
    page.evaluate(() => {
      const node = document.querySelector(".catalog-pending-query");
      return node ? node.textContent.replace(/\s+/g, " ").trim() : null;
    });
  const firstCard = () =>
    page.locator(".catalog-card h3").first().textContent();

  check((await hint()) === null, "an untouched box shows no pending hint");
  await search.fill("kaiser");
  await page.waitForTimeout(400);
  const typedHint = await hint();
  check(
    typedHint !== null && typedHint.includes("kaiser"),
    "unapplied text is marked as pending, naming the text",
  );
  check(
    queries.length === 1,
    "typing still issues no request (the box stays submit-based)",
  );

  await page.getByRole("button", { name: "搜索", exact: true }).click();
  await until(() => queries.length === 2);
  check((await hint()) === null, "submitting clears the pending hint");
  check(
    queries.at(-1).query === "kaiser" && queries.at(-1).page === 0,
    "submitting sends the typed query from the first page",
  );

  // The measured defect: type, then change the sort.
  await search.fill("rome");
  await page.waitForTimeout(300);
  await page.getByLabel("在线模组排序", { exact: true }).selectOption("recent");
  await until(() => queries.length === 3);
  check(
    queries.at(-1).query === "rome",
    "changing the sort applies the visible text instead of the stale query",
  );
  check(
    queries.at(-1).sort === "recent" && queries.at(-1).page === 0,
    "the sort change is applied and a changed query resets the page",
  );
  check(
    (await firstCard()).includes("q=rome"),
    "the results match what the box shows",
  );

  // Type, then page.
  await search.fill("berlin");
  await page.waitForTimeout(300);
  await page.locator(".catalog-pagination button").last().click();
  await until(() => queries.length === 4);
  check(
    queries.at(-1).query === "berlin" && queries.at(-1).page === 0,
    "paging also applies the visible text and resets to its first page",
  );

  // Paging without typing keeps the page.
  await page.locator(".catalog-pagination button").last().click();
  await until(() => queries.length === 5);
  check(
    queries.at(-1).query === "berlin" && queries.at(-1).page === 1,
    "paging with an applied query moves the page",
  );

  // Reverting the box to the applied text removes the hint without a request.
  await search.fill("berlinx");
  await page.waitForTimeout(300);
  check((await hint()) !== null, "edited text is pending again");
  await search.fill("berlin");
  await page.waitForTimeout(400);
  check(
    (await hint()) === null && queries.length === 5,
    "reverting to the applied text clears the hint without a request",
  );

  // Leaving to Steam and coming back keeps the applied search and page.
  await page
    .locator(".discover-source-tabs button", { hasText: "Steam 创意工坊" })
    .click();
  await page.waitForTimeout(1500);
  await page
    .locator(".discover-source-tabs button", { hasText: "Paradox Mods" })
    .click();
  await until(async () => (await firstCard()).includes("q=berlin"));
  check(true, "the applied search survives a trip to the Workshop tab");
  check(
    (await search.inputValue()) === "berlin",
    "the remembered box text matches the remembered request",
  );

  await page.screenshot({
    path: path.join(output, "catalog-search-pending.png"),
  });
  await search.fill("rome");
  await page.waitForTimeout(500);
  await page.screenshot({
    path: path.join(output, "catalog-search-hint.png"),
  });
  check(errors.length === 0, "no renderer errors");
}

try {
  await main();
  console.log(
    JSON.stringify(
      {
        ok: true,
        checks: checks.length,
        labels: checks.map((entry) => entry.label),
        queries,
        rendererErrors: [],
      },
      null,
      2,
    ),
  );
} catch (error) {
  console.error(
    JSON.stringify(
      {
        ok: false,
        error: String(error),
        checks,
        queries,
      },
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
