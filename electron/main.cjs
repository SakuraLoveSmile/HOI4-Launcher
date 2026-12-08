const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  clipboard,
  shell,
  safeStorage,
  screen,
  session,
  utilityProcess,
  // Desktop integration (contract 13): inert off Windows, so importing them is safe.
  Tray,
  Menu,
  Notification,
  nativeImage,
} = require("electron");
const fs = require("node:fs/promises");
const path = require("node:path");
const { createLauncherService } = require("./launcher-service.cjs");
const { createGamePerformanceService } = require("./game-performance.cjs");
const { createCampaignService } = require("./campaigns.cjs");
const { createCrashTriageService } = require("./crash-triage.cjs");
const { createDropImportService } = require("./drop-import.cjs");
const { createDesktopIntegration, parseCommandLine } = require("./desktop-integration.cjs");
const { buildSnapshot } = require("./onboarding.cjs");
const {
  factorOf,
  minimumSize,
  fitStep,
  blocksZoomShortcut,
} = require("./ui-scale.cjs");
const { createPlaysetSnapshotService } = require("./playset-snapshots.cjs");
const { createModCoverageService } = require("./mod-coverage.cjs");
const { createDisplayService } = require("./display-service.cjs");
const { createNewsService } = require("./news-service.cjs");
const { createSteamWorkerClient } = require("./steam-worker-client.cjs");
const { createWorkshopDirectClient } = require("./workshop-direct-client.cjs");
const { createWorkshopDirectService } = require("./workshop-direct.cjs");
const { createSteamMissingService } = require("./steam-missing.cjs");
const { createModProjectService } = require("./mod-projects.cjs");
const { createModProjectUpstream } = require("./mod-project-upstream.cjs");
const { createModProjectController } = require("./mod-project-controller.cjs");
const { createLauncherUpdater } = require("./launcher-updater.cjs");
const { createPublishService } = require("./publish-service.cjs");
const { createPublishArchiveService } = require("./publish-archive.cjs");
const { createNativeI18n } = require("./native-i18n.cjs");
const { createDiagnosticsArchive } = require("./diagnostics-archive.cjs");
const { plainDiagnostic } = require("./diagnostic-message.cjs");
const {
  resolveSystemFolder,
  readGameLogSummary,
  runtimeInfo,
} = require("./system-folders.cjs");
const { createWindowStateStore } = require("./window-state.cjs");
const {
  createDiagnosticsLog,
  sanitizeDiagnosticEvent,
} = require("./diagnostics-log.cjs");

app.setName("IRONCLAD");
// Contract 13.1: the taskbar can start the launcher with a command as well, so the
// first launch handles the same arguments as `second-instance` (below).
const startupAction = parseCommandLine(process.argv);
let mainWindow;
let service;
let launching = false;
let lastLaunch = 0;
const nativeI18n = createNativeI18n();
const t = (key, values) => nativeI18n.t(key, values);
function updateNativeLanguage(settings) {
  nativeI18n.setLanguage(settings?.launcherPreferences?.language);
  mainWindow?.setTitle(t("IRONCLAD · 钢铁雄心 IV 启动器"));
}
const events = [];
let diagnosticsLog;
function recordEvent(action, result, detail = "") {
  const event = sanitizeDiagnosticEvent({
    at: new Date().toISOString(),
    action,
    result,
    detail,
  });
  if (!event) return;
  events.push(event);
  if (events.length > 200) events.shift();
  // Persistence is best-effort and bounded; disk latency must not delay IPC.
  diagnosticsLog?.record(event);
}

// Contract 13.1: a second launch with a jump-list argument is handled by the running
// instance instead of opening a second window.
let desktopIntegration = null;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    if (desktopIntegration?.handleCommandLine(argv)) return;
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    diagnosticsLog = createDiagnosticsLog({
      storageDirectory: path.join(app.getPath("userData"), "logs"),
    });
    recordEvent("app:start", "ok");
    let quitDraining = false;
    let quitDrained = false;
    app.on("will-quit", (event) => {
      if (quitDrained) return;
      // will-quit must be cancelled explicitly: Electron ignores promises
      // returned by event handlers. The log itself bounds its drain deadline.
      event?.preventDefault();
      if (quitDraining) return;
      quitDraining = true;
      recordEvent("app:quit", "ok");
      Promise.resolve()
        .then(() => diagnosticsLog.close())
        .catch(() => {})
        .finally(() => {
          quitDrained = true;
          app.quit();
        });
    });
    let modProjects, projectUpstream, playsetSnapshots, modCoverage;
    // Created with the Steam handlers below; the scan asks it lazily.
    let workshopDirect;
    service = createLauncherService({
      settingsPath: path.join(app.getPath("userData"), "settings.json"),
      documentsPath: app.getPath("documents"),
      // A first-run profile follows the operating system's language. Existing
      // profiles keep whatever they saved; this only seeds the default.
      systemLanguage: () => app.getLocale(),
      getModProjects: async () =>
        modProjects ? (await modProjects.list()).projects : [],
      // docs/mod-repository.md 5.3: the download library is one more Workshop root.
      getDownloadLibrary: () => workshopDirect?.getLibrary() ?? null,
      // 6.1: deleted repository projects can go back to their repository folder.
      getTrashRoots: async () =>
        modProjects ? modProjects.repositoryRoots() : [],
      resolveProjectVersion: (id, version) =>
        modProjects.resolveVersion(id, version),
      // Contract 7.5: a plain launch belongs to the campaign whose save changed while
      // it ran, when exactly one campaign qualifies.
      onGameExit: async ({
        recordId,
        triageId,
        triageRound,
        code,
        startedAt,
        exitedAt,
      }) => {
        if (!recordId) return;
        // Contract 10.5: a test launch records its exit on the session so the round
        // can be answered.
        if (triageId) {
          try {
            await crashTriage.recordTest({
              triageId,
              round: triageRound,
              recordId,
              exit: { status: "exited", code: code ?? null },
            });
          } catch {
            // A missed test record only means the round cannot be answered yet.
          }
          return;
        }
        // Contract 13.2/13.3: the tray follows the game, and a crashed exit may notify
        // (the module itself checks focus, switches and the running-game queue).
        try {
          const { launchFailure } = await import("../src/launch-exit.mjs");
          if (launchFailure(code ?? null)) {
            const state = await service.getState();
            await desktopIntegration?.notify?.("crash", {
              title: "游戏异常退出",
              body: t("运行 {0} 分钟后退出，退出码 {1}", {
                0: Math.max(
                  1,
                  Math.round(
                    (Date.parse(exitedAt) - Date.parse(startedAt)) / 60000,
                  ),
                ),
                1: String(code ?? "?"),
              }),
              onClick: () => desktopIntegration?.navigate?.({ page: "home" }),
            });
          }
        } catch {
          // A missing notification must never disturb the exit path.
        }
        await desktopIntegration?.gameExited?.();
        // The exit settles the record; keep the jump list's "上次使用" in step.
        refreshJumpList();
        try {
          const { campaignId } = await campaigns.attributeLaunch({
            startedAt,
            exitedAt,
          });
          if (campaignId)
            await service.updateLaunchRecord(recordId, { campaignId });
        } catch {
          // Attribution is a nicety: it must never surface as a launch failure.
        }
      },
    });
    const gamePerformance = createGamePerformanceService({
      storageDirectory: path.join(app.getPath("userData"), "game-performance"),
      monitorPath: app.isPackaged
        ? path.join(process.resourcesPath, "performance-monitor.exe")
        : path.join(__dirname, "..", "assets", "game-performance-monitor.exe"),
    });
    let projectController = null;
    const campaigns = createCampaignService({
      storageDirectory: path.join(app.getPath("userData"), "campaigns"),
      launcher: service,
      isGameRunning: async () => (await service.getLaunchStatus()).running,
      // Contract 7.2: the baseline for "since you last played" is the newest launch
      // record that belongs to the campaign.
      launchRecords: (query) => service.getLaunchRecords(query),
      // Contract 7.4: freezing copies Steam mods through the same project path
      // the local-projects page uses.
      freeze: {
        createProject: (input) => {
          if (!projectController) throw new Error("本地项目尚未就绪。");
          return projectController.createModProject({
            ...input,
            baselineKnown: true,
          });
        },
        deleteProject: (id) => projectController?.removeModProject(id),
      },
    });
    const crashTriage = createCrashTriageService({
      storageDirectory: path.join(app.getPath("userData"), "crash-triage"),
      context: async (playsetId) => {
        const state = await service.getSourceState();
        const playable =
          state.settings.playsets.find(
            (item) => item.id === (playsetId || state.settings.activePlaysetId),
          ) || state.settings.playsets[0];
        const enabled = new Set(playable.modIds || []);
        const { resolveReferences } = await import(
          "../src/features/deps/deps.mjs"
        );
        const resolver = resolveReferences(state.mods || []);
        const references = new Map();
        for (const mod of state.mods || []) {
          const ids = [];
          for (const reference of mod.dependencies || []) {
            const target = resolver.resolve(reference);
            if (target) ids.push(target.id);
          }
          references.set(mod.id, ids);
        }
        const records = await service
          .getLaunchRecords({ limit: 50 })
          .catch(() => []);
        const crashed =
          records.find(
            (item) => item.purpose !== "triage" && item.exit?.crashed,
          ) || null;
        return {
          instanceId: state.settings.activeGameInstanceId,
          playsetId: playable.id,
          playsetName: playable.name,
          mods: (state.mods || []).map((mod) => ({
            id: mod.id,
            name: mod.name,
            enabled: enabled.has(mod.id),
          })),
          references,
          order:
            playable.modOrder.length > 0 ? playable.modOrder : playable.modIds,
          disabledDlcIds: playable.disabledDlcIds ?? null,
          crash: crashed
            ? {
                code: crashed.exit.code ?? null,
                durationMs: Math.max(
                  0,
                  Date.parse(crashed.exitedAt) - Date.parse(crashed.startedAt),
                ),
              }
            : null,
          modGroupsEnabled: (playable.modIds || []).length > 0,
        };
      },
    });
    // Windows needs an AppUserModelID for jump lists and notifications (13.1/13.3).
    if (process.platform === "win32")
      app.setAppUserModelId?.("io.ironclad.launcher");
    // Contract 13.1: the taskbar entries must follow playset changes, launches,
    // version-instance switches and language changes. Every write goes through
    // `launcher:save`, so refreshing after a successful save covers all of them.
    const refreshJumpList = () =>
      desktopIntegration?.applyJumpList?.().catch(() => {});
    const closeAfterJumpListLaunch = () => {
      desktopIntegration.showWindow(true);
      setTimeout(() => mainWindow?.close(), 250);
    };
    desktopIntegration = createDesktopIntegration({
      app,
      Tray,
      Menu,
      Notification,
      nativeImage,
      platform: process.platform,
      icons: {
        normal: path.join(__dirname, "..", "assets", "tray.png"),
        running: path.join(__dirname, "..", "assets", "tray-running.png"),
      },
      getWindow: () => mainWindow,
      getState: () => service.getState(),
      getLaunchRecords: (query) => service.getLaunchRecords(query),
      locateTraySelect: (patch) =>
        service.saveSettings({ launcherPreferences: patch }),
      // Contract 13.2: the tray item opens the same game log folder as the palette.
      openGameLogs: () => {
        service
          .getState()
          .then((state) => resolveSystemFolder("gameLogs", state.paths))
          .then((target) => shell.openPath(target))
          .catch((error) =>
            recordEvent(
              "tray:open-logs",
              "error",
              error?.message || "无法打开游戏日志目录。",
            ),
          );
      },
      handleAction: (action) => {
        // Contract 13.1: jump-list commands got through the same checks as the dock.
        if (action.kind === "open") {
          desktopIntegration.showWindow(true);
          desktopIntegration.navigate({ page: action.page });
          return;
        }
        if (action.kind === "task") {
          desktopIntegration.showWindow(true);
          desktopIntegration.navigate({
            page: "discover",
            params: { refreshSteam: true },
          });
          return;
        }
        // A jump-list launch keeps the window hidden while it starts (and stays
        // hidden when it goes to the tray); only a failed launch shows it.
        (async () => {
          // Contract 13.1: the jump-list launch applies the same Workshop check as
          // the dock (15.3). The playset is switched first so a visible wait state
          // describes the same playset the user asked to launch.
          const settings = await service.saveSettings({
            activePlaysetId: action.playsetId,
          });
          if (
            settings.launcherPreferences?.checkWorkshopBeforeLaunch !== false
          ) {
            const playset = settings.playsets.find(
              (item) => item.id === action.playsetId,
            );
            const steamState = await steam?.call("getState").catch(() => null);
            const { jumpListWaitState } = await import(
              "../src/workshop-wait.mjs"
            );
            // Items served from the download library do not wait for Steam.
            const library = await workshopDirect?.getLibrary().catch(() => null);
            if (
              jumpListWaitState({
                enabled:
                  settings.launcherPreferences?.checkWorkshopBeforeLaunch !==
                  false,
                playset,
                steamState,
                skip: [...(library?.items?.keys() || [])].map(
                  (itemId) => "workshop:" + itemId,
                ),
              }).waiting
            ) {
              desktopIntegration.showWindow(true);
              desktopIntegration.navigate({ page: "home" });
              return;
            }
          }
          const result = await service.launchGame({});
          refreshJumpList();
          if (result?.closeOnLaunch === false) {
            // Contract 13.1: keep the window hidden only when it really goes to
            // the tray; otherwise a jump-list launch that hid it would leave the
            // user with neither a window nor a tray icon.
            if (settings.launcherPreferences?.trayWhileRunning === true) {
              mainWindow?.hide();
              await desktopIntegration?.showTray?.();
            } else {
              desktopIntegration.showWindow(true);
            }
          } else {
            closeAfterJumpListLaunch();
          }
        })().catch(() => {
          // The dock already explains why; the window stays visible.
          desktopIntegration.navigate({ page: "home" });
        });
      },
    });
    refreshJumpList();

    let steamMissing;
    let changingGameDirectory = false;
    let maintaining = false;
    let installingLauncherUpdate = false;
    // Contract 15.2: `instances:create` may reuse a directory the wizard just found.
    // Only paths from the latest snapshot are accepted, so the renderer still cannot
    // hand the main process arbitrary file paths.
    let onboardingInstallDirectories = new Set();
    let activeMutations = 0;
    const passiveChannels = new Set([
      "launcher:state",
      "launcher:status",
      "update:state",
      "update:releases",
      "window:minimize",
      "window:maximize",
      "window:close",
      "mods:thumbnail",
      "steam:state",
      "direct:state",
      "steam-missing:state",
      "publish:status",
      "campaigns:state",
      "campaigns:progress",
      "snapshots:state",
      "snapshots:progress",
      "coverage:progress",
      "performance:state",
      "performance:session",
      "performance:compare",
      "projects:get-mod-projects",
      "projects:get-mod-project-upstream",
      "projects:get-mod-repository",
      "news:state",
      "system:displays",
    ]);
    // State/polled channels are not logged on success: they fire many times a minute
    // and bury real events. Round 34 measured the real profile — 103 of 162 recorded
    // events were `steam-missing:state` and `steam:state` polling, and not one record
    // was an error. The list used to be maintained separately from `passiveChannels`
    // and had drifted by 14 entries, so it is now derived from it; window events stay
    // logged because they are user actions, not polling.
    const quietChannels = new Set(
      [...passiveChannels].filter((name) => !name.startsWith("window:")),
    );
    function storageIdle({
      skipSteamMissing = false,
      skipProjects = false,
    } = {}) {
      if (campaigns.isBusy())
        throw new Error("战役档案正在检查或备份，请等待完成。");
      if (playsetSnapshots?.isBusy())
        throw new Error("正在保存或恢复组合快照，请等待完成。");
      if (modCoverage?.isBusy())
        throw new Error("正在检查跨 Mod 覆盖，请等待完成。");
      if (!skipProjects && (modProjects?.isBusy() || projectUpstream?.isBusy()))
        throw new Error("本地项目正在处理文件或获取上游更新，请等待完成。");
      if (!skipSteamMissing && steamMissing?.isBusy())
        throw new Error(
          "正在处理预设缺失的 Steam 模组，请等待完成或停止后续请求。",
        );
      if (changingGameDirectory || maintaining)
        throw new Error("正在切换游戏目录或维护文件，请等待完成。");
    }
    async function changeGameDirectory(operation) {
      storageIdle();
      if (publisher.isPublishing())
        throw new Error("请先完成模组操作，再切换游戏目录。");
      changingGameDirectory = true;
      try {
        if (launching || (await service.getLaunchStatus()).running)
          throw new Error("请先退出游戏，再切换版本实例或游戏目录。");
        return await operation();
      } finally {
        changingGameDirectory = false;
      }
    }
    async function maintainFiles(operation) {
      storageIdle();
      if (publisher.isPublishing())
        throw new Error("请先完成模组操作，再维护缓存。");
      maintaining = true;
      try {
        return await operation();
      } finally {
        maintaining = false;
      }
    }

    const handle = (name, callback) =>
      ipcMain.handle(name, async (event, ...args) => {
        if (
          event.sender !== mainWindow?.webContents ||
          event.senderFrame !== mainWindow.webContents.mainFrame
        ) {
          throw new Error("无法识别的窗口请求。");
        }
        if (
          installingLauncherUpdate &&
          !["update:state", "window:minimize", "window:maximize"].includes(name)
        )
          throw new Error("正在安装启动器更新，请等待重启完成。");
        const mutating = !passiveChannels.has(name);
        if (mutating) activeMutations++;
        try {
          const result = await callback(...args);
          if (name === "steam:connect" && result?.connected !== true)
            recordEvent(name, "error", "Steam 客户端连接未建立。");
          else if (!quietChannels.has(name)) recordEvent(name, "ok");
          return result;
        } catch (error) {
          recordEvent(name, "error", error?.message || "操作失败");
          const diagnostic = plainDiagnostic(error?.diagnostic);
          if (diagnostic)
            return {
              __ironcladDiagnosticError: 1,
              message: error?.message || "操作失败，请重试。",
              diagnostic,
              ...(typeof error?.code === "string" &&
              /^[A-Z][A-Z0-9_]{0,79}$/.test(error.code)
                ? { code: error.code }
                : {}),
            };
          throw new Error(error?.message || "操作失败，请重试。");
        } finally {
          if (mutating) activeMutations--;
        }
      });

    async function assertUpdateInstallAllowed() {
      storageIdle();
      if (publisher.isPublishing())
        throw new Error("请先完成模组操作，再安装启动器更新。");
      if (workshopDirect?.isBusy())
        throw new Error("请等待启动器下载完成或取消下载，再安装启动器更新。");
      if (launching || (await service.getLaunchStatus()).running)
        throw new Error("请先退出游戏，再安装启动器更新。");
    }
    const launcherUpdater = createLauncherUpdater({
      currentVersion: app.getVersion(),
      storageDirectory: path.join(app.getPath("userData"), "updates"),
      portableExecutable: process.env?.PORTABLE_EXECUTABLE_FILE,
      isPackaged: app.isPackaged,
      platform: process.platform,
      beforeInstall: assertUpdateInstallAllowed,
    });
    // Round 61: reclaim stale installers from earlier runs at startup too, not only
    // when the user clicks 检查更新. Best effort — a cache problem must never block boot.
    launcherUpdater.prune().catch(() => {});
    handle("update:state", () => launcherUpdater.getState());
    handle("update:check", () => launcherUpdater.check());
    handle("update:download", () => launcherUpdater.download());
    handle("update:cancel", () => launcherUpdater.cancel());
    handle("update:log", async () => {
      // Round 60: install() returns a log path but the launcher exits immediately, so the
      // user has no way to find out whether the background replacement succeeded.
      const state = launcherUpdater.getState();
      if (!state.installerLogPath)
        throw new Error("当前没有可查看的更新安装日志。");
      await shell.showItemInFolder(state.installerLogPath);
      return true;
    });
    handle("update:releases", async () => {
      await shell.openExternal(
        "https://github.com/SakuraLoveSmile/HOI4-Launcher/releases",
      );
      return true;
    });
    handle("update:install", async () => {
      if (activeMutations > 1)
        throw new Error("启动器仍在处理其他操作，请等待完成后再安装更新。");
      installingLauncherUpdate = true;
      let started = false;
      try {
        await assertUpdateInstallAllowed();
        const result = await launcherUpdater.install();
        if (!result?.started) throw new Error("更新程序未能启动，请重试。");
        started = true;
        app.quit();
        return result;
      } finally {
        if (!started) installingLauncherUpdate = false;
      }
    });
    app.once("will-quit", () => launcherUpdater.dispose());

    let scaleApplied = false;
    handle("launcher:state", async () => {
      const result = await service.getState();
      updateNativeLanguage(result.settings);
      // Contract 14.3: the first state read is also what applies the saved scale,
      // so startup does not need an extra settings read of its own.
      if (!scaleApplied) {
        scaleApplied = true;
        await applyUiScale(
          result.settings?.launcherPreferences?.uiScale ?? 100,
        ).catch(() => {});
      }
      return result;
    });
    handle("launcher:detect", () =>
      changeGameDirectory(() => service.detectGame()),
    );
    handle("launcher:save", async (patch) => {
      if (
        launching ||
        campaigns.isBusy() ||
        playsetSnapshots?.isBusy() ||
        modCoverage?.isBusy() ||
        maintaining
      )
        throw new Error("正在检查配置或处理文件，请等待完成后再修改设置。");
      const result =
        patch && Object.hasOwn(patch, "gameDirectory")
          ? await changeGameDirectory(() => service.saveSettings(patch))
          : await service.saveSettings(patch);
      updateNativeLanguage(result);
      if (Object.hasOwn(patch?.launcherPreferences || {}, "uiScale"))
        await applyUiScale();
      // Playsets, the active playset, the version instance and the language all
      // appear in the jump list (contract 13.1).
      refreshJumpList();
      return result;
    });
    handle("launcher:status", () => service.getLaunchStatus());
    // Contract 6.1/6.2: launch history and "since the last launch".
    handle("launches:list", (_event, query) => service.getLaunchRecords(query));
    // Contract 15.2: everything the wizard shows, assembled from the existing services.
    handle("onboarding:snapshot", async () => {
      const state = await service.getState();
      const steamState = await steam?.call("getState").catch(() => null);
      const official = await service
        .getOfficialPlaysets?.()
        .catch(() => ({ playsets: [] }));
      const otherInstalls = await service
        .getOtherGameInstalls?.()
        .catch(() => []);
      const installs = otherInstalls || [];
      onboardingInstallDirectories = new Set(
        installs.map((item) => item.directory),
      );
      const saveGames = path.join(state.paths?.userData || "", "save games");
      const names = await fs.readdir(saveGames).catch(() => []);
      const saves = [];
      for (const name of names) {
        if (!name.toLowerCase().endsWith(".hoi4")) continue;
        const stat = await fs
          .stat(path.join(saveGames, name))
          .catch(() => null);
        if (stat)
          saves.push({ filename: name, modifiedAt: stat.mtime.toISOString() });
      }
      return buildSnapshot({
        state,
        steam: steamState,
        official,
        saves,
        otherInstalls: installs,
      });
    });

    handle("drop:inspect", (_event, path) => dropImport.inspect(path));
    handle("drop:commit", (_event, input) => dropImport.commit(input || {}));
    handle("drop:undo", (_event, token) => dropImport.undo(token));
    handle("launches:changes", () => service.getLaunchChanges());
    handle("performance:state", () => gamePerformance.getState());
    handle("performance:session", (id) => gamePerformance.getSession(id));
    handle("performance:enabled", (enabled) =>
      gamePerformance.setEnabled(enabled),
    );
    handle("performance:notes", (id, notes) =>
      gamePerformance.setNotes(id, notes),
    );
    handle("performance:compare", (beforeId, afterId) =>
      gamePerformance.compareSessions(beforeId, afterId),
    );
    handle("campaigns:state", () => campaigns.list());
    handle("campaigns:discover", () => campaigns.discover());
    handle("campaigns:plan-freeze", (_event, id) => campaigns.planFreeze(id));
    handle("campaigns:freeze", (_event, id) => campaigns.freeze(id));
    handle("campaigns:freeze-progress", () => campaigns.getFreezeProgress());
    handle("campaigns:cancel-freeze", () => campaigns.cancelFreeze());
    handle("campaigns:unfreeze", (_event, id) => campaigns.unfreeze(id));
    handle("campaigns:log", (_event, id) => campaigns.log(id));
    handle("triage:state", () => crashTriage.state());
    handle("triage:start", (_event, input) => crashTriage.start(input || {}));
    handle("triage:answer", (_event, input) => crashTriage.answer(input || {}));
    handle("triage:step-back", () => crashTriage.stepBack());
    handle("triage:restart", () => crashTriage.restart());
    handle("triage:end", () => crashTriage.end());
    handle("triage:restore", (_event, session) => crashTriage.restore(session));
    handle("campaigns:set-next-note", (_event, id, text) =>
      campaigns.setNextNote(id, text),
    );
    handle("campaigns:prepare-continue", (_event, id) =>
      campaigns.prepareContinue(id),
    );
    handle("campaigns:bind-file", (_event, input) =>
      campaigns.bindFile(input || {}),
    );
    handle("campaigns:dismiss", (_event, input) =>
      campaigns.dismiss(input || {}),
    );
    handle("campaigns:progress", () => campaigns.getProgress());
    handle("campaigns:cancel", () => campaigns.cancel());
    handle("campaigns:review", (id) =>
      maintainFiles(() => {
        if (launching) throw new Error("游戏正在启动，请稍候。");
        return campaigns.review(id);
      }),
    );
    handle("campaigns:review-current", () =>
      maintainFiles(() => {
        if (launching) throw new Error("游戏正在启动，请稍候。");
        return campaigns.reviewCurrent();
      }),
    );
    handle("campaigns:bind", (input) =>
      maintainFiles(async () => {
        if (
          !input ||
          typeof input !== "object" ||
          Array.isArray(input) ||
          Object.keys(input).some((k) => !["name", "notes"].includes(k))
        )
          throw new Error("战役编辑参数无效。");
        if (launching || (await service.getLaunchStatus()).running)
          throw new Error("请先退出游戏，再绑定存档。");
        const state = await service.getState();
        const result = await dialog.showOpenDialog(mainWindow, {
          title: t("选择战役存档"),
          defaultPath: path.join(state.paths.userData, "save games"),
          properties: ["openFile"],
          filters: [{ name: "HOI4", extensions: ["hoi4"] }],
        });
        if (result.canceled || !result.filePaths[0]) return null;
        return campaigns.bind({ ...input, savePath: result.filePaths[0] });
      }),
    );
    for (const [channel, method] of [
      ["update", "update"],
      ["accept", "acceptEnvironment"],
      ["restore-config", "restoreConfiguration"],
      ["backup", "backup"],
      ["restore-backup", "restoreBackup"],
    ]) {
      handle("campaigns:" + channel, (...args) =>
        maintainFiles(async () => {
          if (launching) throw new Error("游戏正在启动，请稍候。");
          return campaigns[method](...args);
        }),
      );
    }
    handle("campaigns:folder", async (id) =>
      shell.showItemInFolder(await campaigns.resolveSave(id)),
    );
    handle("instances:create", (input) =>
      changeGameDirectory(async () => {
        if (
          !input ||
          typeof input !== "object" ||
          Array.isArray(input) ||
          Object.keys(input).some(
            (key) => !["name", "gameDirectory"].includes(key),
          ) ||
          typeof input.name !== "string" ||
          !input.name.trim() ||
          input.name.trim().length > 128 ||
          /[\0-\x1f]/.test(input.name)
        )
          throw new Error("版本实例名称须为 1 至 128 个字符。");
        // Contract 15.2: the wizard may pass a directory from its own snapshot.
        // Anything else still goes through the native folder picker.
        if (input.gameDirectory !== undefined) {
          if (
            typeof input.gameDirectory !== "string" ||
            !onboardingInstallDirectories.has(input.gameDirectory)
          )
            throw new Error("版本实例配置无效。");
          return service.createGameInstance({
            name: input.name,
            gameDirectory: input.gameDirectory,
          });
        }
        const selected = await dialog.showOpenDialog(mainWindow, {
          title: t("选择包含 hoi4.exe 的游戏文件夹"),
          properties: ["openDirectory"],
        });
        if (selected.canceled || !selected.filePaths[0]) return null;
        return service.createGameInstance({
          name: input.name,
          gameDirectory: selected.filePaths[0],
        });
      }),
    );
    handle("instances:switch", (id) =>
      changeGameDirectory(() => service.switchGameInstance(id)),
    );
    handle("instances:rename", (input) =>
      changeGameDirectory(() => service.renameGameInstance(input)),
    );
    handle("instances:remove", (id) =>
      changeGameDirectory(() => service.removeGameInstance(id)),
    );
    let publisher;

    const steam = createSteamWorkerClient({
      fork: (...args) => utilityProcess.fork(...args),
      scriptPath: path.join(__dirname, "steam-worker.cjs"),
      onPublishStatus: (job) =>
        publisher
          ?.recordStatus(job)
          .catch(() =>
            recordEvent(
              "publish:journal",
              "error",
              "无法保存发布记录，请在工坊确认目标编号。",
            ),
          ),
    });
    publisher = createPublishService({
      storageDirectory: path.join(app.getPath("userData"), "publishing"),
      resolveMod: (id) => service.getLocalModMetadata(id),
      isGameRunning: async () =>
        launching || (await service.getLaunchStatus()).running,
      steam,
    });
    steamMissing = createSteamMissingService({
      storageDirectory: path.join(app.getPath("userData"), "steam-missing"),
      getLauncherState: () => service.getState(),
      steam,
      isGameRunning: async () =>
        launching || (await service.getLaunchStatus()).running,
      assertOperationAllowed: () => {
        storageIdle({ skipSteamMissing: true });
        if (publisher.isPublishing())
          throw new Error(
            "请先完成模组下载、安装或发布，再处理缺失的 Steam 模组。",
          );
      },
    });
    handle("steam-missing:state", () => steamMissing.getState());
    handle("steam-missing:prepare", (input) => steamMissing.prepare(input));
    handle("steam-missing:commit", (planId) => steamMissing.commit(planId));
    handle("steam-missing:cancel", () => steamMissing.cancel());
    app.once("will-quit", () => steamMissing.dispose());
    handle("publish:draft", (id) => publisher.getDraft(id));
    handle("publish:prepare", (input) => {
      storageIdle();
      return publisher.prepare(input);
    });
    handle("publish:commit", (id) => {
      storageIdle();
      return publisher.commit(id);
    });
    handle("publish:cancel", () => publisher.cancel());
    handle("publish:status", () => publisher.getStatus());
    handle("publish:agreement", async () => {
      await shell.openExternal(
        "https://steamcommunity.com/workshop/workshoplegalagreement/",
      );
      return true;
    });
    app.once("will-quit", () => steam.dispose());
    handle("steam:state", () => steam.call("getState"));
    handle("steam:connect", () => {
      storageIdle();
      return steam.call("connect");
    });
    handle("steam:disconnect", () => {
      storageIdle();
      return steam.disconnect();
    });
    handle("steam:browse", (options) => steam.call("browse", options));
    // Launcher download (docs/mod-repository.md): the user's own Steam account,
    // no Steam client; items land in a separate, read-only download library.
    workshopDirect = createWorkshopDirectService({
      storageDirectory: path.join(app.getPath("userData"), "workshop-direct"),
      defaultLibraryRoot: path.join(app.getPath("userData"), "workshop-library"),
      createClient: (hooks) =>
        createWorkshopDirectClient({
          fork: (...args) => utilityProcess.fork(...args),
          scriptPath: path.join(__dirname, "workshop-direct-worker.cjs"),
          ...hooks,
        }),
      safeStorage,
      resolveSystemProxy: (url) => session.defaultSession.resolveProxy(url),
      isGameRunning: async () =>
        launching || (await service.getLaunchStatus()).running,
      // Library folders are read by snapshots, coverage and project copies. A project
      // upstream fetch waits for its own library download (6.4), so only its copy
      // step blocks a swap.
      assertReplaceAllowed: () => {
        storageIdle({ skipProjects: true });
        if (modProjects?.isBusy() || projectUpstream?.isCapturing())
          throw new Error("本地项目正在处理文件或获取上游更新，请等待完成。");
      },
      reservedRoots: async () => {
        const repository = await modProjects?.getRepository().catch(() => null);
        return repository?.root ? [repository.root] : [];
      },
    });
    app.once("will-quit", () => workshopDirect.dispose());
    handle("direct:state", () => workshopDirect.getState());
    handle("direct:probe", (options) =>
      workshopDirect.probeNetwork({ force: options?.force === true }),
    );
    handle("direct:login", (input) => workshopDirect.startLogin(input));
    handle("direct:login-code", (code) => workshopDirect.submitLoginCode(code));
    handle("direct:login-cancel", () => workshopDirect.cancelLogin());
    handle("direct:logout", () => workshopDirect.logout());
    handle("direct:lookup", (text) => workshopDirect.lookup(text));
    handle("direct:download", (ids, options) =>
      workshopDirect.download(ids, { force: options?.force === true }),
    );
    handle("direct:cancel", (jobId) => workshopDirect.cancelJob(jobId));
    handle("direct:clear-jobs", () => workshopDirect.clearJobs());
    handle("direct:check-updates", () => workshopDirect.checkUpdates());
    handle("direct:remove", (ids) => workshopDirect.remove(ids));
    handle("direct:settings", (input) => workshopDirect.setSettings(input));
    handle("direct:choose-library", async () => {
      const result = await dialog.showOpenDialog(mainWindow, {
        title: t("选择下载库位置"),
        properties: ["openDirectory", "createDirectory"],
      });
      if (result.canceled || !result.filePaths[0]) return null;
      return workshopDirect.setLibraryRoot(result.filePaths[0]);
    });
    handle("direct:reset-library", () => workshopDirect.setLibraryRoot(null));
    handle("direct:open", async (id) => {
      const { contentRoot } = await workshopDirect.getLibrary();
      let target = path.dirname(contentRoot);
      if (id === undefined || id === null) await fs.mkdir(target, { recursive: true });
      else if (typeof id === "string" && /^\d{1,20}$/.test(id))
        target = path.join(contentRoot, id);
      else throw new Error("工坊物品 ID 无效。");
      const error = await shell.openPath(target);
      if (error) throw new Error(error);
      return true;
    });
    for (const method of ["subscribe", "unsubscribe", "download"])
      handle(`steam:${method}`, async (id) => {
        storageIdle();
        if ((await service.getLaunchStatus()).running)
          throw new Error("请先退出游戏，再修改工坊订阅或下载内容。");
        storageIdle();
        return steam.call(method, id);
      });
    handle("maintenance:plan", () => service.getCachePlan());
    handle("maintenance:list", () => service.listCacheBackups());
    handle("maintenance:clear", (ids) =>
      maintainFiles(() => service.clearCache(ids)),
    );
    handle("maintenance:restore", (id) =>
      maintainFiles(() => service.restoreCacheBackup(id)),
    );
    handle("maintenance:delete", (id) =>
      maintainFiles(() => service.deleteCacheBackup(id)),
    );
    handle("mods:create", (input) => service.createLocalMod(input));
    handle("mods:metadata", (id) => service.getLocalModMetadata(id));
    handle("mods:thumbnail", (id) => service.getModThumbnail(id));
    handle("mods:update-metadata", (id, input) =>
      service.updateLocalModMetadata(id, input),
    );
    handle("mods:display-name", (input) => service.setModDisplayName(input));
    handle("mods:reset-name", (id) => service.resetModDisplayName(id));
    async function contextMod(id, expected) {
      if (typeof id !== "string" || !id || id.length > 4096)
        throw new Error("模组标识无效。");
      const current = await service.getState();
      if (
        expected &&
        (current.settings.activeGameInstanceId !==
          expected.settings.activeGameInstanceId ||
          path.resolve(current.paths.userData).toLowerCase() !==
            path.resolve(expected.paths.userData).toLowerCase())
      )
        throw new Error("版本实例已变化，请刷新模组列表。");
      const mod = current.mods.find((item) => item.id === id);
      if (!mod) throw new Error("未找到此模组，请刷新后重试。");
      return { current, mod };
    }
    async function connectedSteam() {
      const current = await steam.call("getState");
      if (!current.connected) {
        const connected = await steam.call("connect");
        if (!connected?.connected) throw new Error("Steam 客户端连接未建立。");
      }
    }
    handle("mods:localized-name", async (id) => {
      const { mod } = await contextMod(id);
      const original = mod.originalName || mod.name;
      if (/[\u3400-\u9fff]/.test(original)) return { name: original };
      if (mod.source !== "workshop") return { name: null };
      storageIdle();
      await connectedSteam();
      const localized = await steam.call("getItem", mod.remoteId, {
        language: "schinese",
      });
      return {
        name:
          typeof localized?.name === "string" &&
          /[\u3400-\u9fff]/.test(localized.name)
            ? localized.name.slice(0, 128)
            : null,
      };
    });
    handle("mods:update", async (id) => {
      storageIdle();
      if (publisher.isPublishing())
        throw new Error("请先完成模组操作，再维护缓存。");
      const { current, mod } = await contextMod(id);
      // Contract 16.3: an installed Paradox mod is read-only — no update requests.
      if (mod.source === "pdx" && !mod.projectId)
        throw new Error("Paradox 模组只读保留，不再支持更新。");
      if (mod.source !== "workshop" || mod.projectId)
        throw new Error("本地模组没有可请求的在线更新。");
      // Download-library copies update through the launcher, not the Steam client.
      if (mod.origin === "library") {
        const direct = await workshopDirect.download([mod.remoteId]);
        return { state: await service.getState(), direct };
      }
      return maintainFiles(async () => {
        await contextMod(id, current);
        if (launching || (await service.getLaunchStatus()).running)
          throw new Error("请先退出游戏，再更新或删除模组。");
        await connectedSteam();
        await steam.call("download", mod.remoteId);
        return { state: await service.getState() };
      });
    });
    handle("mods:trash", () => service.listModTrash());
    handle("mods:trash-restore", (id) => service.restoreModTrash(id));
    handle("mods:trash-delete", (id) => service.deleteModTrash(id));
    handle("mods:delete", async (id) => {
      storageIdle();
      if (publisher.isPublishing())
        throw new Error("请先完成模组操作，再维护缓存。");
      const { current, mod } = await contextMod(id);
      if (!mod.canDelete || mod.projectId)
        throw new Error(
          "此模组不能通过右键菜单删除，请使用对应的项目或内容管理功能。",
        );
      // Contract 16.3: installed Paradox mods stay where they are; no uninstall path.
      if (mod.source === "pdx")
        throw new Error("Paradox 模组只读保留，需要时请到模组目录手动删除。");
      if (mod.origin === "library") {
        // The library checks the game and other file work itself.
        await workshopDirect.remove([mod.remoteId]);
        // Steam's copy, if any, takes over; otherwise playsets drop the entry.
        if (mod.steamCopy) return { state: await service.getState() };
        return { state: await service.forgetMod(id, current.paths.userData) };
      }
      return maintainFiles(async () => {
        await contextMod(id, current);
        if (launching || (await service.getLaunchStatus()).running)
          throw new Error("请先退出游戏，再更新或删除模组。");
        if (mod.source === "local") return service.removeLocalMod(id);
        await connectedSteam();
        await steam.call("unsubscribe", mod.remoteId);
        return { state: await service.forgetMod(id, current.paths.userData) };
      });
    });
    modProjects = createModProjectService({
      storageDirectory: path.join(app.getPath("userData"), "mod-projects"),
      getUserDataPath: async () => {
        const state = await service.getSourceState();
        if (!state.game.found)
          throw new Error("请先选择有效的 HOI4 游戏目录。");
        return state.paths.userData;
      },
      isGameRunning: async () =>
        launching || (await service.getLaunchStatus()).running,
      // The repository may not overlap the launcher download library.
      reservedRoots: async () => {
        const library = await workshopDirect.getLibrary().catch(() => null);
        return library?.contentRoot ? [path.dirname(library.contentRoot)] : [];
      },
    });
    playsetSnapshots = createPlaysetSnapshotService({
      storageDirectory: path.join(app.getPath("userData"), "playset-snapshots"),
      launcher: service,
      projects: modProjects,
      isGameRunning: async () =>
        launching || (await service.getLaunchStatus()).running,
    });
    handle("snapshots:state", () => playsetSnapshots.list());
    handle("snapshots:progress", () => playsetSnapshots.getProgress());
    handle("snapshots:cancel", () => playsetSnapshots.cancel());
    for (const [channel, method] of [
      ["create", "create"],
      ["verify", "verify"],
      ["restore", "restore"],
      ["discard", "discard"],
    ])
      handle("snapshots:" + channel, (input) =>
        maintainFiles(() => playsetSnapshots[method](input)),
      );
    handle("snapshots:folder", async (id) => {
      const error = await shell.openPath(
        await playsetSnapshots.resolveDirectory(id),
      );
      if (error) throw new Error(error);
      return true;
    });
    modCoverage = createModCoverageService({ launcher: service });
    handle("coverage:scan", () =>
      maintainFiles(() => {
        if (launching) throw new Error("游戏正在启动，请稍候。");
        return modCoverage.scan();
      }),
    );
    handle("coverage:progress", () => modCoverage.getProgress());
    handle("coverage:cancel", () => modCoverage.cancel());
    handle("coverage:evidence", (reportId, evidenceId) =>
      modCoverage.readEvidence(reportId, evidenceId),
    );
    projectUpstream = createModProjectUpstream({
      projects: modProjects,
      getLauncherState: () => service.getSourceState(),
      steam,
      // 6.4: author updates come through the download library, no Steam client.
      library: workshopDirect,
      isGameRunning: async () =>
        launching || (await service.getLaunchStatus()).running,
      assertOperationAllowed: () => {
        storageIdle({ skipProjects: true });
        if (publisher.isPublishing())
          throw new Error("请先完成模组下载或发布，再获取上游更新。");
      },
    });
    projectController = createModProjectController({
      projects: modProjects,
      upstream: projectUpstream,
      launcher: service,
      runMutation: (operation) => maintainFiles(operation),
      openPath: (target) => shell.openPath(target),
      chooseOpen: async (kind) => {
        const result = await dialog.showOpenDialog(mainWindow, {
          title: t("导入本地项目"),
          properties: kind === "folder" ? ["openDirectory"] : ["openFile"],
          ...(kind === "folder"
            ? {}
            : { filters: [{ name: "ZIP", extensions: ["zip"] }] }),
        });
        const dropImport = createDropImportService({
          storageDirectory: path.join(app.getPath("userData"), "drop-import"),
          service,
          campaigns,
          projects: {
            create: (input) => modProjects.create(input),
            remove: (id) => modProjects.remove(id),
          },
          isGameRunning: async () => (await service.getLaunchStatus()).running,
        });
        return result.canceled ? null : result.filePaths[0];
      },
      chooseDirectory: async () => {
        const result = await dialog.showOpenDialog(mainWindow, {
          title: t("选择模组仓库位置"),
          properties: ["openDirectory", "createDirectory"],
        });
        return result.canceled ? null : result.filePaths[0] || null;
      },
      chooseSave: async () => {
        const result = await dialog.showSaveDialog(mainWindow, {
          title: t("备份本地项目"),
          defaultPath: "ironclad-project.zip",
          filters: [{ name: "ZIP", extensions: ["zip"] }],
        });
        return result.canceled ? null : result.filePath;
      },
    });
    for (const [method, callback] of Object.entries(projectController))
      handle(
        `projects:${method.replace(/[A-Z]/g, (letter) => "-" + letter.toLowerCase())}`,
        callback,
      );
    const news = createNewsService({
      cachePath: path.join(app.getPath("userData"), "cache", "hoi4-news.json"),
    });
    handle("news:state", (options) => news.getNews(options));
    handle("news:open", async (id) => {
      const feed = await news.getNews();
      const item = feed.items.find((item) => item.id === id);
      if (!item) throw new Error("此公告不在当前新闻列表中，请刷新后重试。");
      await shell.openExternal(item.url);
      return true;
    });
    handle("links:open", async (name) => {
      const links = {
        workshop: "https://steamcommunity.com/app/394360/workshop/",
        dlc: "https://store.steampowered.com/dlc/394360/Hearts_of_Iron_IV/",
        community:
          "https://forum.paradoxplaza.com/forum/forums/hearts-of-iron-iv.844/",
        support:
          "https://support.paradoxplaza.com/hc/en-us/categories/202732728-Hearts-of-Iron-IV",
      };
      if (!Object.hasOwn(links, name)) throw new Error("不支持的外部链接。");
      await shell.openExternal(links[name]);
      return true;
    });
    handle("diagnostics:export", async () => {
      const current = await service.getState();
      const result = await dialog.showSaveDialog(mainWindow, {
        title: t("导出启动器诊断"),
        defaultPath: "IRONCLAD-diagnostics.zip",
        filters: [
          { name: "ZIP", extensions: ["zip"] },
          { name: t("诊断 JSON"), extensions: ["json"] },
        ],
      });
      if (result.canceled || !result.filePath) return null;
      const logHistory = await diagnosticsLog.snapshot();
      const report = {
        generatedAt: new Date().toISOString(),
        launcherVersion: app.getVersion(),
        runtime: {
          electron: process.versions.electron,
          node: process.versions.node,
          platform: process.platform,
          arch: process.arch,
        },
        game: current.game,
        paths: current.paths,
        counts: {
          mods: current.mods.length,
          playsets: current.settings.playsets.length,
          dlc: current.dlc.items.length,
        },
        launchStatus: current.launchStatus,
        warnings: current.warnings,
        events: [...events],
        logHistory,
      };
      if (path.extname(result.filePath).toLowerCase() === ".json")
        await fs.writeFile(
          result.filePath,
          JSON.stringify(report, null, 2),
          "utf8",
        );
      else
        await fs.writeFile(
          result.filePath,
          await createDiagnosticsArchive(report),
        );
      return { path: result.filePath };
    });
    const displays = createDisplayService();
    handle("diagnostics:renderer-error", (input) => {
      // Only a short, plain string is accepted: the point is to know that the
      // renderer failed and roughly where, not to let it write arbitrary records.
      if (typeof input !== "string" || !input.trim() || input.length > 800)
        return false;
      const detail = input
        .replace(/[A-Za-z]:\\[^\s"']+/g, "[path]")
        .replace(/[\r\n]+/g, " ")
        .slice(0, 500);
      recordEvent("renderer:error", "error", detail);
      return true;
    });
    handle("system:displays", () => displays.getDisplays());
    // Contract 3.3: fixed keys only, resolved and checked in the main process.
    handle("system:open-folder", async (key) => {
      const state = await service.getState();
      const target = await resolveSystemFolder(key, state.paths);
      const error = await shell.openPath(target);
      if (error) throw new Error(error);
      return true;
    });
    handle("system:game-log-summary", async () => {
      const state = await service.getState();
      return readGameLogSummary(state.paths.gameLogs);
    });
    handle("app:runtime", () => {
      const workArea = (
        mainWindow
          ? screen.getDisplayMatching(mainWindow.getBounds())
          : screen.getPrimaryDisplay()
      ).workAreaSize;
      return runtimeInfo({
        packaged: app.isPackaged,
        platform: process.platform,
        version: app.getVersion(),
        workArea,
      });
    });
    handle("system:copy-text", (text) => {
      if (typeof text !== "string" || text.length > 4 * 1024 * 1024)
        throw new Error("要复制的内容过大或无效。");
      clipboard.writeText(text);
      return true;
    });
    handle("mods:folder", async (id) => {
      const state = await service.getState();
      const mod = state.mods.find((item) => item.id === id);
      if (!mod?.available || !mod.contentPath)
        throw new Error("找不到此模组的本地文件。");
      const stat = await fs.stat(mod.contentPath);
      const target = stat.isDirectory()
        ? mod.contentPath
        : path.dirname(mod.contentPath);
      const error = await shell.openPath(target);
      if (error) throw new Error("无法打开模组所在文件夹。");
      return true;
    });
    handle("mods:page", async (id) => {
      if (typeof id !== "string") throw new Error("模组标识无效。");
      // Old references keep parsing: installed Paradox mods stay readable (16.3).
      const match = /^(workshop|pdx):(\d{1,25})$/.exec(id);
      if (!match) throw new Error("此模组没有可打开的来源页。");
      await shell.openExternal(
        match[1] === "workshop"
          ? "https://steamcommunity.com/sharedfiles/filedetails/?id=" + match[2]
          : "https://mods.paradoxplaza.com/mods/" + match[2] + "/Any",
      );
      return true;
    });
    handle("playsets:official", () => service.getOfficialPlaysets());
    handle("playsets:import-official", (ids) =>
      service.importOfficialPlaysets(ids),
    );
    handle("playsets:import-text", (text) => service.importPlayset(text));
    handle("playsets:export-data", (id) => service.exportPlayset(id));
    handle("playsets:import-file", async () => {
      const result = await dialog.showOpenDialog(mainWindow, {
        title: t("导入预设 JSON"),
        properties: ["openFile"],
        filters: [{ name: t("预设 JSON"), extensions: ["json"] }],
      });
      if (result.canceled || !result.filePaths[0]) return null;
      const file = result.filePaths[0];
      const stat = await fs.stat(file);
      if (!stat.isFile() || stat.size > 4 * 1024 * 1024)
        throw new Error("预设文件必须是小于 4 MB 的 JSON 文件。");
      return service.importPlayset(await fs.readFile(file, "utf8"));
    });
    handle("playsets:export-file", async (id) => {
      const result = await service.exportPlayset(id);
      const dialogResult = await dialog.showSaveDialog(mainWindow, {
        title: t("导出官方兼容预设"),
        defaultPath: "hoi4-playset.json",
        filters: [{ name: t("预设 JSON"), extensions: ["json"] }],
      });
      if (dialogResult.canceled || !dialogResult.filePath) return null;
      await fs.writeFile(
        dialogResult.filePath,
        JSON.stringify(result.document, null, 2),
        "utf8",
      );
      return {
        path: dialogResult.filePath,
        omittedLocalMods: result.omittedLocalMods,
      };
    });
    handle("launcher:choose", () =>
      changeGameDirectory(async () => {
        const result = await dialog.showOpenDialog(mainWindow, {
          title: t("选择包含 hoi4.exe 的游戏文件夹"),
          properties: ["openDirectory"],
        });
        if (result.canceled || !result.filePaths[0]) return null;
        await service.saveSettings({ gameDirectory: result.filePaths[0] });
        return service.getState();
      }),
    );
    handle("launcher:launch", async (request) => {
      storageIdle();
      if (publisher.isPublishing())
        throw new Error("正在发布模组，请等待上传结束后启动游戏。");
      if (launching || Date.now() - lastLaunch < 8000)
        throw new Error("游戏正在启动，请稍候。");
      launching = true;
      try {
        let launchRequest = request;
        if (request && Object.hasOwn(request, "campaignId")) {
          if (
            Object.keys(request).some(
              (k) => !["campaignId", "reviewId"].includes(k),
            )
          )
            throw new Error("启动请求无效。");
          const checked = await campaigns.resolveContinue(
            request.campaignId,
            request.reviewId,
          );
          // The note written for the next session moves onto that launch (7.5).
          const note = await campaigns.takeNextNote(request.campaignId);
          launchRequest = {
            resume: true,
            saveFilename: checked.filename,
            campaignId: request.campaignId,
            note: note || undefined,
          };
        } else if (request && Object.hasOwn(request, "triage")) {
          // Contract 10.5: a triage test launch runs on this round's enabled list.
          if (Object.keys(request).some((key) => key !== "triage"))
            throw new Error("启动请求无效。");
          const session = await crashTriage.state();
          if (!session || session.status !== "running")
            throw new Error("没有进行中的排查。");
          const state = await service.getSourceState();
          if (state.settings.activeGameInstanceId !== session.instanceId)
            throw new Error("排查是在另一个版本实例上开始的，请切回去再试。");
          const { deriveTriage, roundModIds } = await import(
            "../src/features/triage/triage.mjs"
          );
          const derived = deriveTriage(session);
          if (derived.done) throw new Error("这一轮不需要启动测试。");
          const known = new Set((state.mods || []).map((mod) => mod.id));
          const modIds = roundModIds(session, derived);
          const missing = [...session.pinnedModIds, ...modIds].filter(
            (id) => !known.has(id),
          );
          if (missing.length)
            throw new Error("这一轮的模组已经不在模组库里，请从头开始排查。");
          launchRequest = {
            triage: true,
            triageId: session.id,
            triageRound: derived.round,
            playsetOverride: {
              playsetId: "triage-" + session.id,
              playsetName: "排查 · " + session.source.playsetName,
              modIds,
              disabledDlcIds: session.disabledDlcIds ?? null,
            },
          };
        } else if (request && Object.hasOwn(request, "saveFilename"))
          throw new Error("启动请求无效。");
        const result = await service.launchGame(launchRequest);
        lastLaunch = Date.now();
        // The launch record that sorts the jump list was just written (6.1/13.1).
        refreshJumpList();
        // Game launch has committed. Statistics failures must not report a failed
        // launch or roll back files while the successfully started game uses them.
        try {
          // Contract 10.5: test launches never enter the performance statistics.
          if (launchRequest?.triage !== true)
            await gamePerformance.startSession({
              ...result.performanceContext,
              pid: result.pid,
              launchedAt: result.launchedAt,
              executable: result.executable,
            });
        } catch (error) {
          recordEvent(
            "performance:start",
            "error",
            error?.message || "性能采集启动失败，本次游戏仍可正常运行。",
          );
        }
        if (result.closeOnLaunch) setTimeout(() => mainWindow?.close(), 250);
        // Contract 13.2: hide to the tray instead of closing while the game runs.
        if (
          launchRequest?.triage !== true &&
          result.closeOnLaunch === false &&
          desktopIntegration?.enabled === true
        ) {
          const preferences = (await service.getState()).settings
            .launcherPreferences;
          if (preferences?.trayWhileRunning === true) {
            mainWindow?.hide();
            await desktopIntegration?.showTray?.();
          }
        }
        return result;
      } finally {
        launching = false;
      }
    });
    handle("window:minimize", () => mainWindow.minimize());
    handle("window:maximize", () =>
      mainWindow.isMaximized()
        ? mainWindow.unmaximize()
        : mainWindow.maximize(),
    );
    handle("window:close", () => mainWindow.close());

    // Restore the last window rectangle. A window that no longer touches a
    // current work area (monitor removed, DPI change) falls back to the default
    // size rather than opening off screen.
    const windowState = createWindowStateStore({
      filePath: path.join(app.getPath("userData"), "window-state.json"),
    });
    const workAreas = (() => {
      try {
        return screen.getAllDisplays().map((display) => display.workArea);
      } catch {
        return [];
      }
    })();
    const restored = windowState.read(workAreas);
    mainWindow = new BrowserWindow({
      width: restored.bounds?.width || 1320,
      height: restored.bounds?.height || 900,
      ...(restored.bounds
        ? { x: restored.bounds.x, y: restored.bounds.y }
        : {}),
      minWidth: 1000,
      minHeight: 740,
      frame: false,
      show: false,
      backgroundColor: "#111419",
      title: t("IRONCLAD · 钢铁雄心 IV 启动器"),
      icon: path.join(__dirname, "..", "assets", "icon.ico"),
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, "preload.cjs"),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
      },
    });
    if (restored.maximized) mainWindow.maximize();
    // Debounce resizes/moves: dragging a window fires dozens of events and each
    // save is a synchronous write. Only the settled rectangle is persisted.
    let windowSaveTimer = null;
    const currentRect = () => {
      try {
        if (mainWindow.isMaximized()) return { maximized: true, bounds: null };
        const bounds =
          mainWindow.getNormalBounds?.() || mainWindow.getBounds?.() || null;
        return { maximized: false, bounds };
      } catch {
        return null;
      }
    };
    const saveWindowState = () => {
      windowSaveTimer = null;
      const rect = currentRect();
      if (rect?.bounds) windowState.save(rect.bounds, false);
    };
    const scheduleWindowSave = () => {
      if (windowSaveTimer) clearTimeout(windowSaveTimer);
      windowSaveTimer = setTimeout(saveWindowState, 400);
    };
    mainWindow.on("resize", scheduleWindowSave);
    mainWindow.on("move", scheduleWindowSave);
    mainWindow.on("close", () => {
      if (windowSaveTimer) {
        clearTimeout(windowSaveTimer);
        windowSaveTimer = null;
      }
      const rect = currentRect();
      if (rect?.maximized) {
        // Keep the last normal rectangle so un-maximizing still restores it.
        try {
          const bounds = mainWindow.getNormalBounds?.();
          if (bounds) windowState.save(bounds, true);
        } catch {
          /* A window without bounds simply keeps the previous record. */
        }
      } else if (rect?.bounds) {
        windowState.save(rect.bounds, false);
      }
    });
    mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    mainWindow.webContents.on("will-navigate", (event) =>
      event.preventDefault(),
    );
    mainWindow.webContents.session.setPermissionRequestHandler(
      (_webContents, _permission, callback) => callback(false),
    );
    // Contract 14.3: apply the saved interface scale before the window is shown,
    // and keep Chromium's own zoom (pinch, Ctrl+wheel, Ctrl+plus/minus/0) off.
    let appliedScale = null;
    const applyUiScale = async (explicit) => {
      let value = explicit;
      if (value === undefined) {
        const state = await service.getState().catch(() => null);
        value = state?.settings?.launcherPreferences?.uiScale ?? 100;
      }
      const workArea = (() => {
        try {
          return screen.getDisplayMatching(mainWindow.getBounds()).workArea;
        } catch {
          return null;
        }
      })();
      const step = fitStep(value, workArea);
      const factor = factorOf(step);
      const minimum = minimumSize(step);
      appliedScale = step;
      try {
        mainWindow.webContents.setZoomFactor(factor);
      } catch {
        /* A destroyed window keeps its previous zoom. */
      }
      mainWindow.setMinimumSize(minimum.width, minimum.height);
      const [width, height] = mainWindow.getSize();
      if (width < minimum.width || height < minimum.height)
        mainWindow.setSize(
          Math.max(width, Math.min(minimum.width, workArea?.width || minimum.width)),
          Math.max(
            height,
            Math.min(minimum.height, workArea?.height || minimum.height),
          ),
        );
      return { step, factor };
    };
    const lockUiZoom = () => {
      const contents = mainWindow.webContents;
      contents.setVisualZoomLevelLimits?.(1, 1);
      contents.on("zoom-changed", (event) => {
        event.preventDefault?.();
        contents.setZoomFactor(factorOf(appliedScale ?? 100));
      });
      contents.on("before-input-event", (event, input) => {
        if (!blocksZoomShortcut(input)) return;
        event.preventDefault();
        contents.setZoomFactor(factorOf(appliedScale ?? 100));
      });
    };
    lockUiZoom();
    mainWindow.once("ready-to-show", () => {
      if (!startupAction) {
        mainWindow.show();
        return;
      }
      // Contract 13.1: a taskbar command can be the first launch too. Wait for the
      // renderer to be listening on desktop:navigate before acting, and let the
      // command decide whether the window becomes visible (jump-list launch hides
      // to the tray when that preference is on).
      const runStartupCommand = () =>
        setTimeout(
          () => desktopIntegration?.handleCommandLine?.(process.argv),
          400,
        );
      if (mainWindow.webContents.isLoading())
        mainWindow.webContents.once("did-finish-load", runStartupCommand);
      else runStartupCommand();
    });
    let allowPublishClose = false,
      publishClosePrompt = false;
    mainWindow.on("close", (event) => {
      if (
        (!publisher.isPublishing() &&
          !steamMissing.isBusy() &&
          !modProjects.isBusy() &&
          !projectUpstream.isBusy() &&
          !campaigns.isBusy() &&
          !playsetSnapshots.isBusy() &&
          !modCoverage.isBusy()) ||
        allowPublishClose
      )
        return;
      event.preventDefault();
      if (publishClosePrompt) return;
      publishClosePrompt = true;
      dialog
        .showMessageBox(mainWindow, {
          type: "warning",
          title: t("模组操作进行中"),
          message: t(
            publisher.isPublishing()
              ? "关闭启动器会中断发布准备或上传，已经提交的发布操作不会撤回。"
              : steamMissing.isBusy()
                ? "关闭启动器会停止后续 Steam 请求；已提交的订阅或下载不会撤回，下次请先刷新确认结果。"
                : campaigns.isBusy() ||
                    playsetSnapshots.isBusy() ||
                    modCoverage.isBusy()
                  ? "关闭启动器会中断当前本地检查或备份；未完成内容会保留，请在重开后核对。"
                  : modProjects.isBusy() || projectUpstream.isBusy()
                    ? "本地项目正在处理文件或获取上游更新，请等待完成。"
                    : "关闭启动器会中断下载；下次可继续已保存的片段，原有安装会保留。",
          ),
          buttons: [t("继续等待"), t("关闭启动器")],
          defaultId: 0,
          cancelId: 0,
        })
        .then(({ response }) => {
          if (response === 1) {
            allowPublishClose = true;
            mainWindow?.close();
          }
        })
        .finally(() => {
          publishClosePrompt = false;
        });
    });
    mainWindow.loadFile(path.join(__dirname, "..", "dist", "index.html"));
    mainWindow.on("closed", () => {
      mainWindow = null;
    });
  });
}

app.on("window-all-closed", () => app.quit());
