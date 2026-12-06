import { chromium } from "playwright";
import { waitForPreview } from "./preview-server.mjs";
import { spawn } from "node:child_process";
import { once, EventEmitter } from "node:events";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { createLauncherService } = require("../electron/launcher-service.cjs");
const { createCrashTriageService } = require("../electron/crash-triage.cjs");
const root = await fs.mkdtemp(path.join(os.tmpdir(), "ironclad-triage-ui-"));
const output = path.resolve("test-results/roadmap-3/p4c"),
  origin = "http://127.0.0.1:4196";
let browser,
  server,
  page,
  serverLog = "";
const checks = [],
  errors = [],
  external = [];
const check = (value, label) => {
  assert.ok(value, label);
  checks.push(label);
  console.log("PASS " + label);
};
const until = async (fn) => {
  const deadline = Date.now() + 15000;
  while (!(await fn())) {
    if (Date.now() > deadline) throw new Error("Timed out");
    await new Promise((r) => setTimeout(r, 40));
  }
};
try {
  await fs.mkdir(output, { recursive: true });
  const game = path.join(root, "game");
  await fs.mkdir(game, { recursive: true });
  await fs.writeFile(path.join(game, "hoi4.exe"), "fixture never executed");
  await fs.writeFile(
    path.join(game, "launcher-settings.json"),
    '{"rawVersion":"1.19.4.0"}',
  );
  let launches = 0;
  const launcher = createLauncherService({
    settingsPath: path.join(root, "settings.json"),
    documentsPath: root,
    steamRoots: [],
    processProbe: async () => null,
    spawnProcess: () => {
      launches++;
      const child = new EventEmitter();
      child.pid = 123456789;
      child.unref = () => queueMicrotask(() => child.emit("exit", 3));
      queueMicrotask(() => child.emit("spawn"));
      return child;
    },
  });
  const modIds = Array.from(
    { length: 4 },
    (_, index) => "local:mod" + index + ".mod",
  );
  // A harness profile has finished onboarding: the wizard is not under test here.
  await launcher.saveSettings({
    gameDirectory: game,
    playsets: [
      { id: "default", name: "我的 1936", modOrder: modIds, modIds },
      { id: "other", name: "别的组合", modOrder: [], modIds: [] },
    ],
    activePlaysetId: "default",
    launcherPreferences: { closeOnLaunch: false, onboardingCompleted: true },
  });
  // Mod descriptors live under the Paradox user data folder, not documentsPath.
  const paths = (await launcher.getState()).paths;
  const modRoot = path.join(paths.userData, "mod");
  await fs.mkdir(modRoot, { recursive: true });
  for (let index = 0; index < 4; index += 1) {
    await fs.mkdir(path.join(modRoot, "mod" + index), { recursive: true });
    await fs.writeFile(path.join(modRoot, "mod" + index, "events.txt"), "x");
    await fs.writeFile(
      path.join(modRoot, "mod" + index + ".mod"),
      'name="模组' + index + '"\npath="mod/mod' + index + '"\nversion="1"\n',
    );
  }

  let passes = 0;
  let references = new Map();
  const triage = createCrashTriageService({
    storageDirectory: path.join(root, "triage"),
    context: async () => ({
      instanceId: "default",
      playsetId: "default",
      playsetName: "我的 1936",
      mods: modIds.map((id) => ({ id, enabled: true, name: id })),
      references,
      order: modIds,
      disabledDlcIds: null,
      crash: { code: 3, durationMs: 6 * 60000 },
      modGroupsEnabled: true,
    }),
  });

  const state = await launcher.getState();
  const api = {
    getState: () => launcher.getState(),
    getLaunchStatus: () => launcher.getLaunchStatus(),
    getModThumbnail: async () => null,
    getNews: async () => ({ items: [], source: "fixture" }),
    getSteamMissingMods: async () => ({ job: null, plan: null }),
    getCrashTriage: () => triage.state(),
    startCrashTriage: (input) => triage.start(input),
    answerCrashTriage: (input) => triage.answer(input),
    stepBackCrashTriage: () => triage.stepBack(),
    restartCrashTriage: () => triage.restart(),
    endCrashTriage: () => triage.end(),
    restoreCrashTriage: (session) => triage.restore(session),
    // A test launch always exits with a crash code in this fixture, so the page can be
    // answered immediately (the real launcher waits for the real game).
    launchGame: async (request) => {
      console.log("FIXTURE launchGame", JSON.stringify(request));
      if (!request?.triage) throw new Error("只在排查里启动");
      passes += 1;
      const session = await triage.state();
      await triage.recordTest({
        triageId: session.id,
        round: session.history.length + 1,
        recordId: "record-" + passes,
        exit: { status: "exited", code: 3 },
      });
      return {
        pid: 123456789,
        launchedAt: new Date().toISOString(),
        closeOnLaunch: false,
      };
    },
    getLaunchStatus: async () => ({
      running: false,
      pid: null,
      lastExitCode: null,
    }),
    updatePlayset: (id, patch) => launcher.updatePlayset(id, patch),
    saveSettings: (patch) => launcher.saveSettings(patch),
    getLaunchRecords: () => [],
    getLaunchChanges: () => ({ baseline: null }),
  };

  server = spawn(
    process.execPath,
    [
      "node_modules/vite/bin/vite.js",
      "preview",
      "--host",
      "127.0.0.1",
      "--port",
      "4196",
      "--strictPort",
    ],
    {
      cwd: path.resolve("."),
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  server.stdout.on("data", (b) => (serverLog += b));
  server.stderr.on("data", (b) => (serverLog += b));
  await waitForPreview({
    server,
    getLog: () => serverLog,
    origin,
  });
  browser = await chromium.launch({
    channel: process.env.TEST_BROWSER_CHANNEL || "msedge",
    headless: true,
  });
  page = await browser.newPage({
    viewport: { width: 1440, height: 980 },
    reducedMotion: "reduce",
  });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => console.log("PAGE:", m.text().slice(0, 160)));
  await page.route("**/*", (route) => {
    if (
      route
        .request()
        .url()
        .startsWith(origin + "/")
    )
      return route.continue();
    external.push(route.request().url());
    return route.abort();
  });
  await page.exposeBinding("fixtureInvoke", (_source, method, args) => {
    if (!Object.hasOwn(api, method)) throw new Error("Unknown method");
    return api[method](...args);
  });
  await page.addInitScript((methods) => {
    window.launcher = Object.fromEntries(
      methods.map((method) => [
        method,
        (...args) => window.fixtureInvoke(method, args),
      ]),
    );
  }, Object.keys(api));

  const openTriage = async () => {
    await page.goto(origin);
    await page
      .getByRole("button", { name: /模组管理/ })
      .first()
      .click();
    await page
      .getByRole("button", { name: "找出导致崩溃的模组", exact: true })
      .first()
      .click();
    await page
      .getByRole("heading", { name: "找出导致崩溃的模组", exact: true })
      .waitFor();
  };

  await page.goto(origin);
  await page
    .getByRole("button", { name: /模组管理/ })
    .first()
    .click();
  const entry = page
    .getByRole("button", { name: "找出导致崩溃的模组", exact: true })
    .first();
  await entry.waitFor();
  check(true, "the mods page offers the crash-triage entry");

  await entry.click();
  await page
    .getByRole("heading", { name: "找出导致崩溃的模组", exact: true })
    .waitFor();
  await page.getByRole("button", { name: "开始排查", exact: true }).click();
  await page
    .getByRole("heading", { name: "还有 4 组嫌疑", exact: true })
    .waitFor();
  check(true, "starting groups the four enabled mods as suspects");

  const roundTitle = () => page.locator(".triage-round-title").innerText();
  check((await roundTitle()).includes("第 1 轮"), "round 1 is shown");

  const answer = async (label) => {
    // The dock button is exercised by hand; the harness drives the same IPC call.
    await page.evaluate(() => window.launcher.launchGame({ triage: true }));
    await until(
      async () =>
        !(await page
          .getByRole("button", { name: "还会崩", exact: true })
          .isDisabled()),
    );
    await page.getByRole("button", { name: label, exact: true }).click();
  };

  await answer("还会崩");
  await page
    .getByRole("heading", { name: "还有 2 组嫌疑", exact: true })
    .waitFor();
  check(true, "answering crash halves the suspects");

  // A split round that crashes a single group confirms it at once, so the confirmation
  // round only appears when the crash is in the half that was *not* enabled.
  await answer("没崩了");
  await page.getByRole("heading", { name: /第 3 轮 · 确认/ }).waitFor();
  check(true, "one suspect left means the confirmation round");

  await answer("还会崩");
  await page.getByRole("heading", { name: /找到了/ }).waitFor();
  check(true, "the confirmation round reports the found mod");

  await page.screenshot({
    path: path.join(output, "triage-found.png"),
    fullPage: true,
  });

  await page.getByRole("button", { name: /中停用它/ }).click();
  await until(
    async () =>
      (
        (await launcher.getState()).settings.playsets.find(
          (p) => p.id === "default",
        )?.modIds || []
      ).length === 3,
  );
  check(
    true,
    "disabling removes exactly the found mod from the original playset",
  );

  await page.getByRole("button", { name: "撤销", exact: true }).click();
  await until(
    async () =>
      (
        (await launcher.getState()).settings.playsets.find(
          (p) => p.id === "default",
        )?.modIds || []
      ).length === 4,
  );
  check(true, "undo restores the playset members");

  await page.getByRole("button", { name: "退回上一轮", exact: true }).click();
  await page.getByRole("heading", { name: /第 3 轮 · 确认/ }).waitFor();
  check(true, "stepping back re-opens the confirmation round");

  // P4c: restart offers an undo record and restore returns the previous round.
  await page.getByRole("button", { name: "从头开始", exact: true }).click();
  await page.getByRole("heading", { name: "还有 4 组嫌疑", exact: true }).waitFor();
  await page.getByText("已从头开始排查", { exact: true }).waitFor();
  check(true, "restart pushes the triage undo toast");
  await page
    .locator(".ui-undo__item")
    .getByRole("button", { name: "撤销", exact: true })
    .click();
  await page.getByRole("heading", { name: /第 3 轮 · 确认/ }).waitFor();
  check(true, "undoing restart restores the previous round");

  // P4c: ending triage is undoable as well.
  await page.getByRole("button", { name: "结束排查", exact: true }).click();
  await page.getByRole("heading", { level: 1, name: "模组管理" }).waitFor();
  await page.getByText("已结束崩溃排查", { exact: true }).waitFor();
  await page
    .locator(".ui-undo__item")
    .getByRole("button", { name: "撤销", exact: true })
    .click();
  await until(async () => (await triage.state())?.status === "running");
  check(true, "undoing end restores the running session");
  await page.getByRole("button", { name: "找出导致崩溃的模组", exact: true }).click();
  await page.getByRole("heading", { name: /第 3 轮 · 确认/ }).waitFor();
  check(true, "the restored session is shown again");

  // P4c: a found multi-mod group can be narrowed within the group. The first round
  // enables only the pinned module (the one referenced by another member).
  references = new Map([[modIds[0], [modIds[1]]]]);
  await triage.end();
  await triage.start({ playsetId: "default" });
  await page.getByRole("heading", { name: "还有 3 组嫌疑", exact: true }).waitFor();
  await answer("还会崩");
  await page.getByRole("heading", { name: "还有 2 组嫌疑", exact: true }).waitFor();
  await answer("还会崩");
  await page.getByRole("heading", { name: /找到了/ }).waitFor();
  await page
    .getByRole("button", { name: "在这一组里继续排查", exact: true })
    .click();
  await page.getByRole("heading", { name: /第 1 轮 · 只启用固定模组/ }).waitFor();
  check(
    (await page.locator(".triage-pills .triage-pill.is-on").allInnerTexts()).join(",") ===
      "模组1",
    "the within-group round enables only the pinned module",
  );
  await answer("还会崩");
  await page.getByRole("heading", { name: /找到了：模组1/ }).waitFor();
  check(true, "the within-group round can confirm the pinned module");

  check(errors.length === 0, "no page errors: " + errors.join(" | "));
  check(external.length === 0, "no external requests: " + external.join(" | "));
  await page.screenshot({
    path: path.join(output, "triage-round.png"),
    fullPage: true,
  });
} catch (error) {
  console.error(error);
  await fs.writeFile(
    path.join(output, "triage-failure.png"),
    await page?.screenshot({ fullPage: true }).catch(() => Buffer.alloc(0)),
  );
  throw error;
} finally {
  await browser?.close();
  server?.kill();
  await fs.rm(root, { recursive: true, force: true });
}
console.log(JSON.stringify({ ok: true, checks }));
