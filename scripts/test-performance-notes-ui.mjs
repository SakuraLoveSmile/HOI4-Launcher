// Unsaved play notes must survive switching records (round 46).
//
// Measured in round 46: typing notes for one play session and then picking another
// discarded the text with no warning; switching back showed an empty box. Notes are the
// only user-authored data on the statistics page.
import assert from "node:assert/strict";
import path from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chromium } from "playwright";
import { waitForPreview, freePort } from "./preview-server.mjs";

const output = path.join("test-results", "0.30.0");
const checks = [];
const saved = [];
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

  const sessions = Array.from({ length: 4 }, (_, index) => ({
    id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    startedAt: new Date(Date.UTC(2026, 0, 20 - index, 12, 0, 0)).toISOString(),
    status: "completed",
    durationMs: 3600000,
    cpuAveragePercent: 20 + index,
    cpuPeakPercent: 45,
    memoryAverageBytes: 2 * 1024 ** 3,
    memoryPeakBytes: 3 * 1024 ** 3,
    sampleCount: 720,
    playsetName: "自用",
    modCount: 395,
    notes: index === 1 ? "这一条原来就有备注" : "",
  }));
  const detail = (item) => ({
    ...item,
    samples: [
      {
        offsetMs: 0,
        cpuPercent: 20,
        memoryBytes: 2 * 1024 ** 3,
        privateMemoryBytes: 2 * 1024 ** 3,
      },
    ],
    privateMemoryAverageBytes: 2 * 1024 ** 3,
    privateMemoryPeakBytes: 3 * 1024 ** 3,
    trendDownsampled: false,
    samplingGapCount: 0,
    logicalCpuCount: 16,
    launchMode: "normal",
    gameVersion: "1.19.5.0",
    instanceName: "默认版本",
  });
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
    if (name === "getGamePerformance")
      return {
        enabled: true,
        supported: true,
        intervalMs: 5000,
        sessions: structuredClone(sessions),
        notice: null,
      };
    if (name === "getGamePerformanceSession") {
      const found = sessions.find((item) => item.id === args?.[0]);
      return found ? detail(found) : null;
    }
    if (name === "setGamePerformanceNotes") {
      saved.push([args?.[0], args?.[1]]);
      const found = sessions.find((item) => item.id === args?.[0]);
      if (found) found.notes = args?.[1] ?? "";
      return detail(found ?? sessions[0]);
    }
    if (name === "compareGamePerformance") return null;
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
    "getGamePerformance",
    "getGamePerformanceSession",
    "compareGamePerformance",
    "setGamePerformanceNotes",
    "setGamePerformanceEnabled",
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
    .getByRole("button", { name: /游戏统计/ })
    .first()
    .click();
  await page.getByLabel("本次游玩备注", { exact: true }).waitFor();

  const notes = page.getByLabel("本次游玩备注", { exact: true });
  const hint = () =>
    page.evaluate(() => {
      const node = document.querySelector(".performance-notes .inline-note");
      return node ? node.textContent.replace(/\s+/g, " ").trim() : null;
    });
  const picker = page.getByLabel("选择游玩记录", { exact: true });

  check((await hint()) === null, "no unsaved hint on an untouched note");
  await notes.fill("这是一段还没保存的备注");
  await page.waitForTimeout(400);
  check(
    (await hint()) ===
      "这条备注还没有保存；切换记录不会丢失，保存后才写入本机。",
    "typing shows an unsaved hint that says switching will not lose it",
  );

  // Capture the unsaved state while the hint is on screen.
  await page.screenshot({ path: path.join(output, "play-notes-unsaved.png") });

  // Switch to a session that already has notes.
  await picker.selectOption({ index: 1 });
  await page.waitForTimeout(1200);
  check(
    (await notes.inputValue()) === "这一条原来就有备注",
    "switching shows the other session's saved note",
  );
  check(saved.length === 0, "switching alone writes nothing");

  // Back: the draft is still there.
  await picker.selectOption({ index: 0 });
  await page.waitForTimeout(1200);
  check(
    (await notes.inputValue()) === "这是一段还没保存的备注",
    "the unsaved draft survives the round trip",
  );
  check(
    (await hint()) !== null,
    "the round-tripped draft is still marked unsaved",
  );

  // Round 64: leave the whole page and come back. The component unmounts, so only the
  // mirrored store can bring the draft back.
  await page
    .getByRole("button", { name: /模组管理/ })
    .first()
    .click();
  await page.waitForTimeout(700);
  await page
    .getByRole("button", { name: /游戏统计/ })
    .first()
    .click();
  await page.getByLabel("本次游玩备注", { exact: true }).waitFor();
  await page.waitForTimeout(900);
  check(
    (await page.getByLabel("本次游玩备注", { exact: true }).inputValue()) ===
      "这是一段还没保存的备注",
    "an unsaved note survives leaving the statistics page and returning",
  );

  // Saving clears both the hint and the draft.
  await page.getByRole("button", { name: "保存游玩备注", exact: true }).click();
  await page.waitForTimeout(1500);
  check(saved.length === 1, "saving writes exactly once");
  check(
    saved[0][1] === "这是一段还没保存的备注",
    "the saved text is the draft",
  );
  check((await hint()) === null, "saving clears the unsaved hint");
  check(
    await page
      .getByRole("button", { name: "保存游玩备注", exact: true })
      .isDisabled(),
    "the save button is disabled once nothing changed",
  );

  // After saving, switching away and back shows the saved value.
  await picker.selectOption({ index: 1 });
  await page.waitForTimeout(1200);
  await picker.selectOption({ index: 0 });
  await page.waitForTimeout(1200);
  check(
    (await notes.inputValue()) === "这是一段还没保存的备注",
    "the saved note is what comes back",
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
    JSON.stringify({ ok: false, error: String(error), checks, saved }, null, 2),
  );
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => {});
  server?.kill();
  if (server) await once(server, "exit").catch(() => {});
}
