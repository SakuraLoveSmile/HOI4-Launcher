// Real-machine desktop integration check (Roadmap 3 P4f / contract 13).
//
// Runs the real `electron/desktop-integration.cjs` against the real Electron Tray,
// Menu, Notification and nativeImage objects, then records what the OS reports plus
// screenshots of the tray menu and the three notifications. Screenshots of native
// Windows UI only show it when the interactive session is unlocked; the report records
// the session state so a lock screen is never mistaken for missing UI.
//
// Run with:  npm run verify:desktop-integration
//
// Some shells export ELECTRON_RUN_AS_NODE, which turns Electron into plain Node and
// removes the app API. Re-exec once with the variable removed (same guard as
// scripts/smoke-desktop.cjs).
const electronModule = require("electron");
if (typeof electronModule === "string") {
  const { spawnSync } = require("node:child_process");
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const result = spawnSync(electronModule, process.argv.slice(1), {
    stdio: "inherit",
    env,
  });
  process.exit(result.status === null ? 1 : result.status);
}
const { app, BrowserWindow, Tray, Menu, Notification, nativeImage, screen, desktopCapturer } = require("electron");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs/promises");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const output = path.join(root, "test-results", "roadmap-3", "windows", "desktop-integration");
// The main process passes an interpolating t(key, values); mirror it here so the
// captured tray menu is what a user would really see.
const t = (text, values) =>
  values
    ? text.replace(/\{(\d+)\}/g, (match, index) =>
        Object.hasOwn(values, index) ? String(values[index]) : match,
      )
    : text;
const results = { startedAt: new Date().toISOString(), checks: [], screenshots: [], errors: [] };
const check = (condition, message, detail) => {
  results.checks.push({ ok: Boolean(condition), message, detail: detail ?? null });
  console.log((condition ? "PASS " : "FAIL ") + message + (detail ? " — " + detail : ""));
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function sessionLocked() {
  try {
    const outputText = execFileSync("tasklist", ["/FI", "IMAGENAME eq LogonUI.exe", "/NH"], {
      encoding: "utf8",
      windowsHide: true,
      timeout: 10_000,
    });
    return /LogonUI\.exe/i.test(outputText);
  } catch {
    return null;
  }
}

async function screenshot(name) {
  try {
    const display = screen.getPrimaryDisplay();
    const size = display.size;
    const sources = await desktopCapturer.getSources({
      types: ["screen"],
      thumbnailSize: { width: size.width, height: size.height },
    });
    const source = sources.find((item) => item.id === "screen:0:0") || sources[0];
    if (!source) throw new Error("no screen source");
    const file = path.join(output, name + ".png");
    await fs.writeFile(file, source.thumbnail.toPNG());
    results.screenshots.push(file);
    console.log("SHOT " + file);
    return file;
  } catch (error) {
    results.errors.push("screenshot " + name + ": " + error.message);
    console.log("SHOT-FAIL " + name + ": " + error.message);
    return null;
  }
}

async function automaticDestinations() {
  const directory = path.join(app.getPath("appData"), "Microsoft", "Windows", "Recent", "AutomaticDestinations");
  try {
    const names = await fs.readdir(directory);
    const files = [];
    for (const name of names) {
      const stat = await fs.stat(path.join(directory, name));
      files.push({ name, mtimeMs: stat.mtimeMs, bytes: stat.size });
    }
    return { directory, files };
  } catch (error) {
    return { directory, files: [], error: error.message };
  }
}

// The OS-level answer for a toast: Electron emits "show" when Windows displays it and
// "failed" when Windows rejects it. A locked session neither shows nor fails here.
function observeNotification(notification, timeoutMs = 6000) {
  return new Promise((resolve) => {
    const observation = { shown: false, failed: null, clicked: false };
    const finish = () => {
      clearTimeout(timer);
      resolve(observation);
    };
    const timer = setTimeout(finish, timeoutMs);
    notification.on?.("show", () => {
      observation.shown = true;
      finish();
    });
    notification.on?.("failed", (_event, error) => {
      observation.failed = String(error || "notification failed");
      finish();
    });
    notification.on?.("click", () => {
      observation.clicked = true;
    });
  });
}

app.whenReady().then(async () => {
  await fs.mkdir(output, { recursive: true });
  app.setAppUserModelId("io.ironclad.launcher");
  results.sessionLockedAtStart = sessionLocked();
  const win = new BrowserWindow({ width: 1200, height: 800, show: false });
  const { createDesktopIntegration } = require(path.join(root, "electron", "desktop-integration.cjs"));

  const preferences = {
    trayWhileRunning: true,
    restoreOnGameExit: true,
    notifyCrash: true,
    notifyUpdates: true,
    notifyReady: true,
  };
  const playsets = [
    { id: "default", name: "默认播放集", modIds: ["local:a.mod", "local:b.mod"] },
    { id: "probe", name: "排查播放集", modIds: ["local:c.mod"] },
    { id: "old", name: "旧播放集", modIds: [] },
  ];
  const records = [
    { playsetId: "default", launchedAt: new Date(Date.now() - 3600_000).toISOString(), purpose: "launch" },
    { playsetId: "probe", launchedAt: new Date().toISOString(), purpose: "triage" },
    { playsetId: "old", launchedAt: new Date(Date.now() - 7200_000).toISOString(), purpose: "launch" },
  ];
  const integration = createDesktopIntegration({
    app,
    Tray,
    Menu,
    Notification,
    nativeImage,
    getWindow: () => win,
    getState: async () => ({
      settings: {
        playsets,
        activePlaysetId: "default",
        launchMode: "normal",
        launcherPreferences: preferences,
      },
    }),
    getLaunchRecords: async () => records,
    t,
    platform: "win32",
    icons: {
      normal: path.join(root, "assets", "tray.png"),
      running: path.join(root, "assets", "tray-running.png"),
    },
  });

  // 1. Jump list (contract 13.1).
  const before = await automaticDestinations();
  results.jumpListSettingsBefore = app.getJumpListSettings?.() ?? null;
  let jumpList = null;
  try {
    jumpList = await integration.applyJumpList();
    results.jumpListPayload = jumpList;
    check(Array.isArray(jumpList) && jumpList.length === 2, "app.setJumpList received the two groups");
    const playsetTitles = jumpList?.[0]?.items?.map((item) => item.title) || [];
    check(
      playsetTitles.join("|") === "默认播放集|旧播放集|排查播放集",
      "the playset group sorts by newest launch and keeps never-launched playsets last (triage probe ignored)",
      playsetTitles.join(" , "),
    );
    check(
      jumpList?.[0]?.items?.length <= 5,
      "the playset group stays within the five-item cap",
      String(playsetTitles.length),
    );
    const first = jumpList?.[0]?.items?.[0] || {};
    check(
      first.program === process.execPath &&
        first.args === "--ironclad-launch-playset=default",
      "each playset entry carries the launch argument and the real program path",
      first.args,
    );
    check(
      jumpList?.[1]?.items?.map((item) => item.title).join("|") === "打开模组管理|检查创意工坊更新",
      "the task group carries the mods and Workshop-update tasks",
    );
  } catch (error) {
    results.errors.push("jump list: " + error.message);
    check(false, "app.setJumpList accepts the payload", error.message);
  }
  await sleep(1500);
  const after = await automaticDestinations();
  results.jumpListSettingsAfter = app.getJumpListSettings?.() ?? null;
  results.jumpListCacheTouched = after.files.filter((file) => {
    const previous = before.files.find((item) => item.name === file.name);
    return !previous || previous.mtimeMs !== file.mtimeMs;
  });
  check(
    results.jumpListSettingsAfter !== null || results.jumpListCacheTouched.length > 0,
    "Windows jump-list state is readable after app.setJumpList",
    "settings=" + JSON.stringify(results.jumpListSettingsAfter) + ", cache changes=" + results.jumpListCacheTouched.length,
  );

  // 2. Three notifications (contract 13.3) — real Windows notifications while the
  //    window is hidden. Delivered before the tray implies a running game.
  results.notificationSupported = Notification.isSupported();
  check(Notification.isSupported(), "Windows reports notification support");
  const kinds = [
    ["crash", { title: "游戏异常退出", body: "默认播放集 · 运行 3 分钟后退出，退出码 1" }],
    ["updates", { title: "创意工坊更新完成", body: "更好的苏联 已更新，下次启动前会列出变化。" }],
    ["ready", { title: "可以开始游戏了", body: "云南重置 下载完成，“默认播放集”已就绪。" }],
  ];
  for (const [kind, payload] of kinds) {
    const shown = await integration.notify(kind, payload);
    const observation = shown ? await observeNotification(shown) : { shown: false, failed: "not delivered" };
    results["notification_" + kind] = { delivered: Boolean(shown), ...observation, title: payload.title, body: payload.body };
    await screenshot("notification-" + kind);
    check(
      Boolean(shown),
      "a real Windows notification object is created for " + kind,
      observation.failed ? "OS: " + observation.failed : "OS show event: " + observation.shown,
    );
    check(
      observation.shown === true,
      "Windows reports the " + kind + " notification as shown",
      observation.failed ? "failed: " + observation.failed : "shown=" + observation.shown,
    );
    await sleep(4200);
  }

  // 3. Tray icon and menu (contract 13.2) — real Tray object and native menu.
  const tray = await integration.showTray();
  check(Boolean(tray) && tray.isDestroyed() === false, "the tray icon is created while a game is running");
  const icon = nativeImage.createFromPath(path.join(root, "assets", "tray-running.png"));
  check(icon.isEmpty() === false, "the tray icon image is non-empty", icon.getSize().width + "x" + icon.getSize().height);
  const template = integration.trayMenuTemplate();
  results.trayMenu = template.map((item) =>
    item.type === "separator"
      ? "---"
      : { label: item.label, type: item.type || "normal", checked: item.checked ?? null, enabled: item.enabled !== false },
  );
  check(template[0]?.label?.includes("游戏运行中"), "the tray menu starts with the running status line", template[0]?.label);
  check(template.some((item) => item.label === "显示 IRONCLAD"), "the tray menu offers 显示 IRONCLAD");
  check(
    template.some((item) => item.label === "游戏退出后恢复窗口" && item.type === "checkbox" && item.checked === true),
    "the tray menu carries the restore-on-exit checkbox reflecting the saved preference",
  );
  const menu = Menu.buildFromTemplate(template);
  try {
    tray.popUpContextMenu(menu, { x: 1500, y: 780 });
    await sleep(1200);
    await screenshot("tray-menu");
    menu.closePopup(win);
    await sleep(300);
    check(true, "the native tray menu opens over the desktop");
  } catch (error) {
    results.errors.push("tray menu: " + error.message);
    check(false, "the native tray menu opens over the desktop", error.message);
  }

  // 4. Queueing while the game runs: nothing pops up, then the queued item is
  //    delivered when the game exits (contract 13.3).
  const queuedNotification = await integration.notify("crash", { title: "游戏异常退出", body: "排队中的通知" });
  check(queuedNotification === null, "a notification raised while the game runs is queued instead of shown");
  await sleep(1200);
  await screenshot("notification-queued-while-running");
  check(integration.trayInstance?.isDestroyed?.() === false, "the tray stays alive while the queued notification waits");
  const flushStart = Date.now();
  await integration.gameExited();
  void flushStart;
  results.windowVisibleAfterGameExit = win.isVisible();
  check(win.isVisible() === true, "the window is restored when the game exits", "restoreOnGameExit=true");
  await sleep(2200);
  await screenshot("notification-after-game-exit");

  integration.destroy();
  check(integration.trayInstance === null, "the tray is destroyed on teardown");

  results.sessionLockedAtEnd = sessionLocked();
  results.finishedAt = new Date().toISOString();
  results.ok = results.checks.every((item) => item.ok);
  await fs.writeFile(path.join(output, "desktop-integration-report.json"), JSON.stringify(results, null, 2) + "\n");
  console.log("\n" + (results.ok ? "desktop integration: all checks passed" : "desktop integration: FAILURES present"));
  app.exit(results.ok ? 0 : 1);
}).catch((error) => {
  console.error(error);
  app.exit(1);
});





