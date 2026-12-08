"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const vm = require("node:vm");
const { EventEmitter } = require("node:events");
const { randomUUID } = require("node:crypto");

// The actual entry point is evaluated, but every effectful dependency is replaced.
// Application filesystem operations and native windows are mocked; the
// diagnostic helper only builds ZIP bytes in memory from fixture data.
const mainPath = path.resolve(__dirname, "../electron/main.cjs");
const mainSource = fs.readFileSync(mainPath, "utf8");

function gate(t) {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  t.after(() => resolve());
  return { promise, resolve };
}

async function until(predicate) {
  const deadline = Date.now() + 1000;
  while (!predicate()) {
    if (Date.now() > deadline)
      throw new Error("Main-process fixture did not reach expected state");
    await new Promise((resolve) => setImmediate(resolve));
  }
}

async function fixture(t) {
  const root = path.join(os.tmpdir(), "ironclad-main-fixture-" + randomUUID());
  const f = {
    root,
    logEvents: [],
    calls: [],
    hooks: {},
    configs: {},
    handlers: new Map(),
    flags: {
      steamMissingBusy: false,
      projectsBusy: false,
      projectUpstreamBusy: false,
      steamPublishing: false,
      gameRunning: false,
    },
    userData: path.join(root, "hoi4-user-data"),
    gameFound: true,
    settings: { playsets: [], launcherPreferences: { language: "zh-hans" } },
    projects: [],
    mods: [],
    directLibrary: [],
  };
  const call = async (name, args, fallback) => {
    f.calls.push({ name, args });
    if (f.hooks[name]) return f.hooks[name](...args);
    return typeof fallback === "function" ? fallback(...args) : fallback;
  };
  const method =
    (name, fallback = null) =>
    (...args) =>
      call(name, args, fallback);
  const launcher = {
    getState: method("launcher.getState", () => ({
      game: { found: f.gameFound },
      paths: { userData: f.userData },
      mods: f.mods,
      settings: f.settings,
      dlc: { items: [] },
    })),
    getSourceState: method("launcher.getSourceState", () => ({
      game: { found: f.gameFound },
      paths: { userData: f.userData },
      mods: f.mods,
      settings: f.settings,
      dlc: { items: [] },
    })),
    getUserDataPaths: method("launcher.getUserDataPaths", () => ({
      found: f.gameFound,
      userData: f.userData,
    })),
    getLaunchStatus: method("launcher.getLaunchStatus", () => ({
      running: f.flags.gameRunning,
    })),
    detectGame: method("launcher.detectGame", { found: true }),
    createGameInstance: method("launcher.createGameInstance", {
      created: true,
    }),
    switchGameInstance: method("launcher.switchGameInstance", {
      switched: true,
    }),
    renameGameInstance: method("launcher.renameGameInstance", {
      renamed: true,
    }),
    removeGameInstance: method("launcher.removeGameInstance", {
      removed: true,
    }),
    saveSettings: method("launcher.saveSettings", (patch) => {
      f.settings = { ...f.settings, ...patch };
      return f.settings;
    }),
    launchGame: method("launcher.launchGame", {
      launched: true,
      closeOnLaunch: false,
      pid: 43210,
      launchedAt: "2026-10-30T00:00:00.000Z",
      executable: path.join(root, "game", "hoi4.exe"),
      performanceContext: {
        gameVersion: "1.19.4.0",
        instanceId: "default",
        instanceName: "Default",
        playsetId: "campaign",
        playsetName: "Campaign",
        modCount: 3,
        launchMode: "normal",
      },
    }),
    getCachePlan: method("launcher.getCachePlan", []),
    listCacheBackups: method("launcher.listCacheBackups", []),
    clearCache: method("launcher.clearCache", { cleared: true }),
    restoreCacheBackup: method("launcher.restoreCacheBackup", {
      restored: true,
    }),
    createLocalMod: method("launcher.createLocalMod"),
    getLocalModMetadata: method("launcher.getLocalModMetadata"),
    getModThumbnail: method("launcher.getModThumbnail", { dataUrl: "fixture" }),
    setModDisplayName: method("launcher.setModDisplayName"),
    resetModDisplayName: method("launcher.resetModDisplayName"),
    removeLocalMod: method("launcher.removeLocalMod", {
      state: { settings: {} },
    }),
    forgetMod: method("launcher.forgetMod", { settings: {} }),
    updateLocalModMetadata: method("launcher.updateLocalModMetadata"),
    getOfficialPlaysets: method("launcher.getOfficialPlaysets", []),
    getOtherGameInstalls: method("launcher.getOtherGameInstalls", [
      { directory: "C:\\\Games\\HOI4 Old", version: "1.14.10" },
    ]),
    importOfficialPlaysets: method("launcher.importOfficialPlaysets"),
    importPlayset: method("launcher.importPlayset"),
    exportPlayset: method("launcher.exportPlayset"),
  };
  function publisher(name) {
    return {
      isPublishing: () =>
        f.flags.steamPublishing,
      ...Object.fromEntries(
        [
          "getDraft",
          "prepare",
          "commit",
          "cancel",
          "getStatus",
          "refreshStatus",
          "recordStatus",
        ].map((operation) => [
          operation,
          method(`${name}.${operation}`, (value) => ({ value })),
        ]),
      ),
    };
  }
  const steamMissing = {
    isBusy: () => f.flags.steamMissingBusy,
    getState: method("steamMissing.getState", { job: null, plan: null }),
    prepare: async (input) => {
      await f.configs.steamMissing.assertOperationAllowed();
      return call("steamMissing.prepare", [input], {
        id: "reviewed-steam-plan",
      });
    },
    commit: async (planId) => {
      await f.configs.steamMissing.assertOperationAllowed();
      return call("steamMissing.commit", [planId], { status: "queued" });
    },
    cancel: method("steamMissing.cancel"),
    dispose: method("steamMissing.dispose"),
  };
  const projects = {
    isBusy: () => f.flags.projectsBusy,
    getRepository: method("projects.getRepository", () => ({
      root: f.repositoryRoot ?? null,
      available: Boolean(f.repositoryRoot),
    })),
    repositoryRoots: method("projects.repositoryRoots", () =>
      f.repositoryRoot ? [f.repositoryRoot] : [],
    ),
    setRepository: method("projects.setRepository", (root) => ({
      root,
      available: Boolean(root),
    })),
    list: method("projects.list", () => ({
      projects: f.projects,
      busy: f.flags.projectsBusy,
    })),
    get: method("projects.get", (id) => ({
      id,
      name: "Fixture project",
      workPath: path.join(root, "project-work"),
      userData: f.userData,
      modId: "local:fixture-project.mod",
      upstreamRef: null,
    })),
    ...Object.fromEntries(
      [
        "create",
        "captureCandidate",
        "setUpstream",
        "inspect",
        "checkpoint",
        "restore",
        "prepareMerge",
        "previewMerge",
        "readMergeFile",
        "applyMerge",
        "exportProject",
        "importProject",
        "resolveVersion",
      ].map((name) => [name, method("projects." + name)]),
    ),
  };
  const projectUpstream = {
    isBusy: () => f.flags.projectUpstreamBusy,
    isCapturing: () => f.flags.projectCapturing === true,
    getState: method("projectUpstream.getState", { job: null }),
    sourceForMod: method("projectUpstream.sourceForMod", (id) => ({
      sourcePath: path.join(root, "original-content"),
      upstreamRef: {
        provider: "workshop",
        remoteId: "123",
        modId: id,
        revision: "2",
      },
      checkSource: method("projectUpstream.checkSource"),
    })),
    adoptionSource: method("projectUpstream.adoptionSource"),
    check: method("projectUpstream.check"),
    start: method("projectUpstream.start"),
    cancel: method("projectUpstream.cancel", { job: null }),
  };
  const app = new EventEmitter();
  f.app = app;
  Object.assign(app, {
    setName: () => {},
    requestSingleInstanceLock: () => true,
    getPath: (name) => path.join(root, name),
    getVersion: () => "fixture",
    quit: () => {
      f.quitRequested = true;
      f.quitCount = (f.quitCount || 0) + 1;
    },
    whenReady: () => ({
      then: (callback) => {
        f.boot = Promise.resolve().then(callback);
        return f.boot;
      },
    }),
  });
  class FakeWindow extends EventEmitter {
    constructor(options) {
      super();
      f.window = this;
      this.options = options;
      this.title = options.title;
      this.closed = false;
      this.closeEvents = [];
      this.webContents = new EventEmitter();
      this.webContents.mainFrame = {};
      this.webContents.session = { setPermissionRequestHandler: () => {} };
      this.webContents.setWindowOpenHandler = () => {};
    }
    loadFile(file) {
      f.loadedFile = file;
    }
    setTitle(title) {
      this.title = title;
    }
    show() {
      f.showRequested = true;
    }
    close() {
      const event = {
        prevented: false,
        preventDefault() {
          this.prevented = true;
        },
      };
      this.closeEvents.push(event);
      this.emit("close", event);
      if (!event.prevented) {
        this.closed = true;
        this.emit("closed");
      }
    }
    isMinimized() {
      return false;
    }
    isMaximized() {
      return false;
    }
    restore() {}
    focus() {}
    minimize() {}
    maximize() {}
    unmaximize() {}
  }
  const fakeElectron = {
    app,
    BrowserWindow: FakeWindow,
    ipcMain: {
      handle: (name, handler) => {
        assert.equal(f.handlers.has(name), false, "IPC names must be unique");
        f.handlers.set(name, handler);
      },
    },
    dialog: {
      showOpenDialog: method("dialog.open", {
        canceled: false,
        filePaths: [path.join(root, "selected-directory")],
      }),
      showSaveDialog: method("dialog.save", { canceled: true }),
      showMessageBox: method("dialog.message", { response: 0 }),
    },
    clipboard: {
      writeText: () => {
        throw new Error("Unexpected real clipboard request");
      },
    },
    shell: {
      openExternal: method("shell.external"),
      openPath: method("shell.path", ""),
    },
    safeStorage: {
      encryptString: () => {
        throw new Error("Unexpected credential access");
      },
      decryptString: () => {
        throw new Error("Unexpected credential access");
      },
      isEncryptionAvailable: () => false,
    },
    utilityProcess: {
      fork: () => {
        throw new Error("Native worker spawning is forbidden in this fixture");
      },
    },
    session: {
      defaultSession: {
        resolveProxy: method("session.resolveProxy", "DIRECT"),
      },
    },
  };
  const factories = {
    // Pure helpers for the system-folder IPC; the real implementation is exercised by
    // tests/system-folders.test.cjs, so main only needs them to exist here.
    "./system-folders.cjs": {
      resolveSystemFolder: async () => "",
      readGameLogSummary: async () => ({ latest: null }),
      runtimeInfo: () => ({
        packaged: false,
        platform: process.platform,
        version: "test",
        workArea: { width: 1320, height: 900 },
      }),
    },
    "./launcher-updater.cjs": {
      createLauncherUpdater: (config) => {
        f.configs.updater = config;
        return {
          getState: method("updater.getState", {
            status: "ready",
            canInstall: true,
          }),
          check: method("updater.check"),
          download: method("updater.download"),
          cancel: method("updater.cancel"),
          prune: method("updater.prune"),
          install: async () => {
            await config.beforeInstall();
            return call("updater.install", [], { started: true });
          },
          dispose: method("updater.dispose"),
        };
      },
    },
    "./mod-coverage.cjs": {
      createModCoverageService: (config) => {
        f.configs.coverage = config;
        return Object.fromEntries([
          ["isBusy", () => f.flags.coverageBusy || false],
          ...["scan", "getProgress", "cancel", "readEvidence"].map((name) => [
            name,
            method("coverage." + name),
          ]),
        ]);
      },
    },
    "./playset-snapshots.cjs": {
      createPlaysetSnapshotService: (config) => {
        f.configs.snapshots = config;
        return Object.fromEntries([
          ["isBusy", () => f.flags.snapshotsBusy || false],
          ...[
            "list",
            "getProgress",
            "cancel",
            "create",
            "verify",
            "restore",
            "resolveDirectory",
          ].map((name) => [name, method("snapshots." + name)]),
        ]);
      },
    },
    "./ui-scale.cjs": {
      factorOf: () => 1,
      minimumSize: () => ({ width: 1000, height: 740 }),
      fitStep: (value) => value,
      blocksZoomShortcut: () => false,
    },
    "./onboarding.cjs": {
      buildSnapshot: (input) => ({ snapshot: true, ...input }),
    },
    "./desktop-integration.cjs": {
      // The startup command-line parser is real code in production; the migration
      // harness exercises main.cjs with ordinary arguments, so it reports "no command".
      parseCommandLine: () => null,
      createDesktopIntegration: (config) => {
        f.configs.desktop = config;
        return {
          enabled: false,
          applyJumpList: async () => null,
          handleCommandLine: () => false,
          navigate: (payload) => f.calls.push({ name: "desktop.navigate", args: [payload] }),
          showWindow: () => null,
          hideWindow: () => null,
          showTray: async () => null,
          gameExited: async () => null,
          notify: async () => null,
          flush: () => [],
          destroy: () => undefined,
        };
      },
    },
    "./drop-import.cjs": {
      createDropImportService: (config) => {
        f.configs.drop = config;
        return Object.fromEntries(
          ["inspect", "commit", "undo"].map((name) => [
            name,
            method("drop." + name),
          ]),
        );
      },
    },
    "./crash-triage.cjs": {
      createCrashTriageService: (config) => {
        f.configs.triage = config;
        return Object.fromEntries(
          [
            "state",
            "start",
            "answer",
            "stepBack",
            "restart",
            "end",
            "restore",
            "recordTest",
          ].map((name) => [name, method("triage." + name)]),
        );
      },
    },
    "./campaigns.cjs": {
      createCampaignService: (config) => {
        f.configs.campaigns = config;
        return Object.fromEntries([
          ["isBusy", () => f.flags.campaignsBusy || false],
          ...[
            "list",
            "getProgress",
            "cancel",
            "bind",
            "update",
            "review",
            "reviewCurrent",
            "resolveContinue",
            "acceptEnvironment",
            "restoreConfiguration",
            "backup",
            "restoreBackup",
            "resolveSave",
            "discover",
            "bindFile",
            "dismiss",
            "prepareContinue",
            "planFreeze",
            "freeze",
            "getFreezeProgress",
            "cancelFreeze",
            "unfreeze",
            "log",
            "setNextNote",
            "takeNextNote",
            "attributeLaunch",
          ].map((name) => [name, method("campaigns." + name)]),
        ]);
      },
    },
    "./game-performance.cjs": {
      createGamePerformanceService: (config) => {
        f.configs.performance = config;
        return {
          getState: method("performance.getState", {
            enabled: true,
            supported: true,
            intervalMs: 5000,
            sessions: [],
            notice: null,
          }),
          getSession: method("performance.getSession"),
          setEnabled: method("performance.setEnabled"),
          setNotes: method("performance.setNotes"),
          compareSessions: method("performance.compareSessions"),
          startSession: method("performance.startSession", {
            id: "fixture-session",
            status: "recording",
          }),
        };
      },
    },
    "./diagnostic-message.cjs": require("../electron/diagnostic-message.cjs"),
    "./native-i18n.cjs": require("../electron/native-i18n.cjs"),
    "./diagnostics-archive.cjs": require("../electron/diagnostics-archive.cjs"),
    "./diagnostics-log.cjs": {
      sanitizeDiagnosticEvent: require("../electron/diagnostics-log.cjs")
        .sanitizeDiagnosticEvent,
      createDiagnosticsLog: (config) => {
        f.configs.diagnostics = config;
        return {
          record: (event) => {
            f.logEvents.push({ ...event });
            return true;
          },
          snapshot: method("diagnostics.snapshot", () => ({
            schemaVersion: 1,
            directory: config.storageDirectory,
            limits: { maxFileBytes: 2097152, maxFiles: 3, maxPending: 64 },
            status: {
              available: true,
              reason: null,
              closed: false,
              droppedEvents: 0,
              writeFailures: 0,
              issues: [],
            },
            files: [],
          })),
          close: method("diagnostics.close", { available: true, closed: true }),
        };
      },
    },
    "./launcher-service.cjs": {
      createLauncherService: (config) => {
        f.configs.launcher = config;
        return launcher;
      },
    },
    "./display-service.cjs": {
      createDisplayService: () => ({
        getDisplays: method("display.getDisplays", []),
      }),
    },
    "./news-service.cjs": {
      createNewsService: () => ({
        getNews: method("news.getNews", { items: [] }),
      }),
    },
    "./steam-worker-client.cjs": {
      createSteamWorkerClient: (config) => {
        f.configs.steam = config;
        return {
          call: method("steam.call"),
          disconnect: method("steam.disconnect"),
          dispose: method("steam.dispose"),
        };
      },
    },
    "./workshop-direct-client.cjs": {
      createWorkshopDirectClient: (config) => {
        f.configs.directClient = config;
        return {
          call: method("directClient.call"),
          dispose: method("directClient.dispose"),
          running: () => false,
        };
      },
    },
    "./workshop-direct.cjs": {
      createWorkshopDirectService: (config) => {
        f.configs.direct = config;
        return {
          getState: method("direct.getState", { jobs: [] }),
          getLibrary: method("direct.getLibrary", () => ({
            contentRoot: path.join(root, "downloads", "394360"),
            error: null,
            items: new Map(f.directLibrary.map((id) => [id, {}])),
          })),
          probeNetwork: method("direct.probeNetwork", {}),
          startLogin: method("direct.startLogin", {}),
          submitLoginCode: method("direct.submitLoginCode", {}),
          cancelLogin: method("direct.cancelLogin", {}),
          logout: method("direct.logout", {}),
          lookup: method("direct.lookup", { items: [] }),
          download: method("direct.download", { queued: [], skipped: [] }),
          cancelJob: method("direct.cancelJob", {}),
          clearJobs: method("direct.clearJobs", {}),
          checkUpdates: method("direct.checkUpdates", {}),
          remove: method("direct.remove", { removed: [] }),
          setSettings: method("direct.setSettings", {}),
          setLibraryRoot: method("direct.setLibraryRoot", {}),
          isBusy: () => f.flags.directBusy === true,
          dispose: method("direct.dispose"),
        };
      },
    },
    "./steam-missing.cjs": {
      createSteamMissingService: (config) => {
        f.configs.steamMissing = config;
        return steamMissing;
      },
    },
    "./mod-projects.cjs": {
      createModProjectService: (config) => {
        f.configs.projects = config;
        return projects;
      },
    },
    "./mod-project-upstream.cjs": {
      createModProjectUpstream: (config) => {
        f.configs.projectUpstream = config;
        return projectUpstream;
      },
    },
    "./mod-project-controller.cjs": {
      // The controller has no filesystem/native effects of its own. Using it
      // here exercises the actual named IPC boundary with only mock delegates.
      createModProjectController: (config) => {
        f.configs.projectController = config;
        return require("../electron/mod-project-controller.cjs").createModProjectController(
          config,
        );
      },
    },
    "./publish-service.cjs": {
      createPublishService: (config) => {
        f.configs.steamPublisher = config;
        return publisher("steamPublisher");
      },
    },
    "./publish-archive.cjs": {
      createPublishArchiveService: () => ({
        createArchive: method("archives.createArchive"),
      }),
    },
    "./window-state.cjs": {
      // Window geometry is not part of the migration contract; the fixture
      // window has no real rectangle, so this only proves it stays inert.
      createWindowStateStore: (config) => {
        f.configs.windowState = config;
        return {
          read: () => ({ maximized: false, bounds: null }),
          save: () => true,
        };
      },
    },
  };
  const context = vm.createContext({
    require(name) {
      if (name === "electron") return fakeElectron;
      if (name === "node:path") return path;
      if (name === "node:fs/promises")
        return new Proxy(
          {},
          {
            get:
              (_object, operation) =>
              (...args) => {
                const name = "fs." + String(operation);
                if (Object.hasOwn(f.hooks, name)) return call(name, args);
                throw new Error(
                  "Filesystem operation forbidden: " + String(operation),
                );
              },
          },
        );
      if (Object.hasOwn(factories, name)) return factories[name];
      throw new Error("Unmocked main dependency: " + name);
    },
    __dirname: path.dirname(mainPath),
    process: {
      versions: { electron: "fixture", node: "fixture" },
      platform: "win32",
      arch: "x64",
    },
    console,
    setTimeout: () => {
      throw new Error("Unexpected application timer");
    },
  });
  new vm.Script(mainSource, { filename: mainPath }).runInContext(context);
  await f.boot;
  f.count = (name) => f.calls.filter((item) => item.name === name).length;
  f.invokeAs = (name, event, ...args) => {
    const handler = f.handlers.get(name);
    assert.ok(handler, "Missing actual main IPC handler: " + name);
    return handler(event, ...args);
  };
  f.invoke = (name, ...args) =>
    f.invokeAs(
      name,
      {
        sender: f.window.webContents,
        senderFrame: f.window.webContents.mainFrame,
      },
      ...args,
    );
  t.after(() => app.emit("will-quit"));
  return f;
}

test("launcher update reserves the exit gate while preparing and rejects in-flight mutations", async (t) => {
  const f = await fixture(t);
  const pendingSave = gate(t);
  f.hooks["launcher.saveSettings"] = () => pendingSave.promise;
  const saving = f.invoke("launcher:save", { test: true });
  await until(() => f.count("launcher.saveSettings") === 1);
  await assert.rejects(f.invoke("update:install"), /其他操作/);
  assert.equal(f.count("updater.install"), 0);
  pendingSave.resolve({ launcherPreferences: {} });
  await saving;
  const pendingInstall = gate(t);
  f.hooks["updater.install"] = () => pendingInstall.promise;
  const installing = f.invoke("update:install");
  await until(() => f.count("updater.install") === 1);
  await assert.rejects(
    f.invoke("launcher:save", { test: true }),
    /正在安装启动器更新/,
  );
  await assert.rejects(f.invoke("launcher:launch"), /正在安装启动器更新/);
  await assert.rejects(f.invoke("update:install"), /正在安装启动器更新/);
  const eventsBefore = f.logEvents.length;
  await f.invoke("update:state");
  assert.equal(
    f.logEvents.length,
    eventsBefore,
    "polling updates does not fill diagnostics logs",
  );
  pendingInstall.resolve({ started: true });
  await installing;
  assert.equal(f.quitRequested, true);
});

test("launcher updates use only the fixed repository release page and cancel on exit", async (t) => {
  const f = await fixture(t);
  await f.invoke("update:releases", "https://untrusted.invalid");
  assert.deepEqual(
    f.calls.find((entry) => entry.name === "shell.external").args,
    ["https://github.com/SakuraLoveSmile/HOI4-Launcher/releases"],
  );
  f.app.emit("will-quit");
  assert.equal(f.count("updater.dispose"), 1);
});

const guardedOperations = [
  ["launcher:detect", [], "launcher.detectGame"],
  [
    "launcher:save",
    [{ gameDirectory: "fixture-path" }],
    "launcher.saveSettings",
  ],
  ["launcher:choose", [], "dialog.open"],
  ["instances:create", [{ name: "旧版本" }], "launcher.createGameInstance"],
  ["instances:switch", ["default"], "launcher.switchGameInstance"],
  [
    "instances:rename",
    [{ id: "default", name: "默认" }],
    "launcher.renameGameInstance",
  ],
  ["instances:remove", ["old-version"], "launcher.removeGameInstance"],
  ["mods:update", ["workshop:123"], "steam.call"],
  ["mods:delete", ["workshop:123"], "launcher.forgetMod"],
  ["maintenance:clear", [["shader-cache"]], "launcher.clearCache"],
  ["maintenance:restore", ["backup-1"], "launcher.restoreCacheBackup"],
  ["publish:prepare", [{ modId: "local:fixture" }], "steamPublisher.prepare"],
  ["publish:commit", ["plan-1"], "steamPublisher.commit"],
  ["steam-missing:prepare", [{ playsetId: "default" }], "steamMissing.prepare"],
  ["steam-missing:commit", ["reviewed-plan"], "steamMissing.commit"],
];

test("campaign binding accepts only native-selected saves and reserves the operation during the picker", async (t) => {
  const f = await fixture(t),
    picker = gate(t);
  await assert.rejects(
    f.invoke("campaigns:bind", { savePath: "renderer-selected.hoi4" }),
    /参数无效/,
  );
  assert.equal(f.count("dialog.open"), 0);
  f.hooks["dialog.open"] = () => picker.promise;
  const pending = f.invoke("campaigns:bind", {
    name: "Campaign",
    notes: "Notes",
  });
  await until(() => f.count("dialog.open") === 1);
  await assert.rejects(f.invoke("launcher:launch", {}), /文件/);
  await assert.rejects(
    f.invoke("launcher:save", { launchMode: "debug" }),
    /处理文件/,
  );
  picker.resolve({
    canceled: false,
    filePaths: [path.join(f.userData, "save games", "selected.hoi4")],
  });
  await pending;
  assert.equal(
    f.calls.find((c) => c.name === "campaigns.bind").args[0].savePath,
    path.join(f.userData, "save games", "selected.hoi4"),
  );
});

test("a campaign continue resolves a reviewed identity and never accepts a renderer save path", async (t) => {
  const f = await fixture(t);
  f.hooks["campaigns.resolveContinue"] = async () => ({
    filename: "reviewed.hoi4",
  });
  await assert.rejects(
    f.invoke("launcher:launch", {
      saveFilename: "injected.hoi4",
      resume: true,
    }),
    /无效/,
  );
  await f.invoke("launcher:launch", {
    campaignId: "campaign",
    reviewId: "review",
  });
  assert.deepEqual(
    JSON.parse(
      JSON.stringify(
        f.calls.find((c) => c.name === "launcher.launchGame").args[0],
      ),
    ),
    // Contract 7.5: the launch carries the campaign so the record can be attributed.
    { resume: true, saveFilename: "reviewed.hoi4", campaignId: "campaign" },
  );
});

test("campaign checks exclude launches and configuration changes while cancellation stays available", async (t) => {
  const f = await fixture(t);
  f.flags.campaignsBusy = true;
  await assert.rejects(f.invoke("launcher:launch", {}), /战役档案/);
  await assert.rejects(
    f.invoke("launcher:save", { activePlaysetId: "other" }),
    /检查配置/,
  );
  await assert.rejects(f.invoke("instances:switch", "other"), /战役档案/);
  await f.invoke("campaigns:progress");
  await f.invoke("campaigns:cancel");
  assert.equal(f.count("campaigns.getProgress"), 1);
  assert.equal(f.count("campaigns.cancel"), 1);
});

test("snapshot creation reserves game and file operations until its promise settles", async (t) => {
  const f = await fixture(t),
    copying = gate(t);
  f.hooks["snapshots.create"] = () => copying.promise;
  const pending = f.invoke("snapshots:create", { name: "Stable combination" });
  await until(() => f.count("snapshots.create") === 1);
  await assert.rejects(f.invoke("launcher:launch", {}), /文件/);
  await assert.rejects(
    f.invoke("launcher:save", { launchMode: "debug" }),
    /处理文件/,
  );
  await assert.rejects(f.invoke("campaigns:backup", "campaign"), /文件/);
  await f.invoke("snapshots:progress");
  await f.invoke("snapshots:cancel");
  copying.resolve({ id: "snapshot" });
  await pending;
  assert.equal(f.count("snapshots.getProgress"), 1);
  assert.equal(f.count("snapshots.cancel"), 1);
  await f.invoke("launcher:save", { launchMode: "debug" });
  assert.equal(f.count("launcher.saveSettings"), 1);
});

test("snapshot work blocks reverse instance switches and folder requests resolve only recorded IDs", async (t) => {
  const f = await fixture(t);
  f.flags.snapshotsBusy = true;
  await assert.rejects(f.invoke("instances:switch", "other"), /组合快照/);
  await assert.rejects(f.invoke("launcher:launch", {}), /组合快照/);
  f.flags.snapshotsBusy = false;
  f.hooks["snapshots.resolveDirectory"] = async (id) => {
    assert.equal(id, "known-snapshot");
    return path.join(f.root, "snapshots", "known-snapshot");
  };
  await f.invoke("snapshots:folder", "known-snapshot");
  assert.equal(
    f.calls.find((c) => c.name === "shell.path").args[0],
    path.join(f.root, "snapshots", "known-snapshot"),
  );
});

test("performance IPC uses the protected bridge without logging high-frequency reads", async (t) => {
  const f = await fixture(t);
  const state = await f.invoke("performance:state");
  assert.equal(state.enabled, true);
  await f.invoke("performance:session", "chosen-id");
  await f.invoke("performance:enabled", false);
  await f.invoke("performance:notes", "chosen-id", "user note");
  await f.invoke("performance:compare", "chosen-id", "other-id");
  assert.deepEqual(
    f.calls.find((item) => item.name === "performance.setNotes").args,
    ["chosen-id", "user note"],
  );
  assert.deepEqual(
    f.calls.find((item) => item.name === "performance.compareSessions").args,
    ["chosen-id", "other-id"],
  );
  assert.deepEqual(
    f.calls.find((item) => item.name === "performance.getSession").args,
    ["chosen-id"],
  );
  assert.deepEqual(
    f.calls.find((item) => item.name === "performance.setEnabled").args,
    [false],
  );
  assert.equal(
    f.logEvents.some(
      (item) =>
        item.action === "performance:state" ||
        item.action === "performance:session" ||
        item.action === "performance:compare",
    ),
    false,
  );
  assert.equal(
    f.logEvents.some(
      (item) => item.action === "performance:enabled" && item.result === "ok",
    ),
    true,
  );
  assert.equal(
    f.configs.performance.storageDirectory,
    path.join(f.root, "userData", "game-performance"),
  );
});

test("performance collection starts only after launch and its failure cannot undo a running game", async (t) => {
  const f = await fixture(t);
  f.hooks["performance.startSession"] = () => {
    throw new Error("Sampler failed");
  };
  const result = await f.invoke("launcher:launch", {});
  assert.equal(result.launched, true);
  assert.equal(f.count("launcher.launchGame"), 1);
  assert.equal(f.count("performance.startSession"), 1);
  assert.ok(
    f.calls.findIndex((item) => item.name === "launcher.launchGame") <
      f.calls.findIndex((item) => item.name === "performance.startSession"),
  );
  const input = f.calls.find((item) => item.name === "performance.startSession")
    .args[0];
  assert.equal(input.pid, result.pid);
  assert.equal(input.executable, result.executable);
  assert.equal(input.playsetName, "Campaign");
  assert.equal(input.modCount, 3);
  assert.equal(f.count("launcher.getState"), 0);
  assert.ok(
    f.logEvents.some(
      (event) =>
        event.action === "performance:start" && event.result === "error",
    ),
  );
});

test("a failed game launch never creates a performance session", async (t) => {
  const f = await fixture(t);
  f.hooks["launcher.launchGame"] = () => {
    throw new Error("Launch rejected");
  };
  await assert.rejects(f.invoke("launcher:launch", {}), /Launch rejected/);
  assert.equal(f.count("performance.startSession"), 0);
});

test("project factories use source-only launcher scans and named version resolution without recursive project scans", async (t) => {
  const f = await fixture(t);
  f.projects = [{ id: "fixture-project", name: "Fixture project" }];
  assert.equal(await f.configs.launcher.getModProjects(), f.projects);
  assert.equal(f.count("projects.list"), 1);
  await f.configs.launcher.resolveProjectVersion(
    "fixture-project",
    "snapshot-1",
  );
  assert.deepEqual(
    f.calls.find((entry) => entry.name === "projects.resolveVersion").args,
    ["fixture-project", "snapshot-1"],
  );
  assert.equal(await f.configs.projects.getUserDataPath(), f.userData);
  assert.equal(
    (await f.configs.projectUpstream.getLauncherState()).paths.userData,
    f.userData,
  );
  assert.equal(f.count("launcher.getSourceState"), 2);
  assert.equal(f.count("launcher.getState"), 0);
  assert.equal(
    f.configs.projectController.projects,
    f.configs.projectUpstream.projects,
  );
  assert.equal(
    path.basename(f.configs.projects.storageDirectory),
    "mod-projects",
  );
  f.gameFound = false;
  await assert.rejects(f.configs.projects.getUserDataPath(), /选择有效的 HOI4/);
});

test("project work and upstream retrieval exclude launch and competing mutations while state and cancellation remain available", async (t) => {
  for (const flag of ["projectsBusy", "projectUpstreamBusy"]) {
    const f = await fixture(t);
    f.flags[flag] = true;
    for (const [channel, args, delegate] of guardedOperations) {
      await assert.rejects(f.invoke(channel, ...args), /本地项目/);
      assert.equal(f.count(delegate), 0, channel);
    }
    await assert.rejects(f.invoke("launcher:launch", {}), /本地项目/);
    await assert.rejects(
      f.invoke("projects:checkpoint-mod-project", "project-1", "checkpoint"),
      /本地项目/,
    );
    assert.equal(f.count("launcher.launchGame"), 0);
    assert.equal(f.count("projects.checkpoint"), 0);
    await f.invoke("projects:get-mod-projects");
    await f.invoke("projects:get-mod-project-upstream");
    await f.invoke("projects:cancel-mod-project-upstream");
    assert.equal(f.count("projects.list"), 1);
    assert.equal(f.count("projectUpstream.getState"), 1);
    assert.equal(f.count("projectUpstream.cancel"), 1);
    f.flags[flag] = false;
  }
});

test("choosing a game directory reserves while the native dialog is pending and releases on cancel", async (t) => {
  const f = await fixture(t),
    dialogGate = gate(t);
  f.hooks["dialog.open"] = () => dialogGate.promise;
  const pending = f.invoke("launcher:choose");
  await until(() => f.count("dialog.open") === 1);
  await assert.rejects(
    f.invoke("launcher:choose"),
    /切换|等待/,
  );
  dialogGate.resolve({ canceled: true, filePaths: [] });
  assert.equal(await pending, null);
  assert.equal(f.count("launcher.saveSettings"), 0);
});

test("mod display-name IPC delegates only identifiers and keeps original metadata out of the renderer's control", async (t) => {
  const f = await fixture(t);
  const input = { modId: "workshop:123", name: "中文名", kind: "translated" };
  await f.invoke("mods:display-name", input);
  await f.invoke("mods:reset-name", "workshop:123");
  assert.equal(
    f.calls.find((call) => call.name === "launcher.setModDisplayName").args[0],
    input,
  );
  assert.equal(
    f.calls.find((call) => call.name === "launcher.resetModDisplayName")
      .args[0],
    "workshop:123",
  );
  assert.equal(f.count("steam.call"), 0);
});

test("Chinese names use the existing Steam title query and never send arbitrary text to a translation provider", async (t) => {
  const f = await fixture(t);
  f.mods = [
    {
      id: "workshop:123",
      source: "workshop",
      remoteId: "123",
      originalName: "English title",
    },
  ];
  f.hooks["steam.call"] = async (method, id, options) =>
    method === "getState"
      ? { connected: true }
      : { name: options?.language === "schinese" ? "工坊中文名" : "ignored" };
  assert.equal(
    (await f.invoke("mods:localized-name", "workshop:123")).name,
    "工坊中文名",
  );
  const lookup = f.calls.find(
    (call) => call.name === "steam.call" && call.args[0] === "getItem",
  );
  assert.equal(lookup.args[1], "123");
  assert.equal(lookup.args[2].language, "schinese");
  f.mods[0].originalName = "已有中文";
  const before = f.count("steam.call");
  assert.equal(
    (await f.invoke("mods:localized-name", "workshop:123")).name,
    "已有中文",
  );
  assert.equal(f.count("steam.call"), before);
  await assert.rejects(f.invoke("mods:localized-name", "missing"), /未找到/);
});

test("Steam context actions reserve switching and launch while a request is pending", async (t) => {
  const f = await fixture(t),
    request = gate(t);
  f.mods = [
    {
      id: "workshop:123",
      source: "workshop",
      remoteId: "123",
      canDelete: true,
    },
  ];
  f.hooks["steam.call"] = async (method) =>
    method === "getState" ? { connected: true } : request.promise;
  const updating = f.invoke("mods:update", "workshop:123");
  await until(() =>
    f.calls.some(
      (call) => call.name === "steam.call" && call.args[0] === "download",
    ),
  );
  await assert.rejects(f.invoke("instances:switch", "default"), /维护|等待/);
  await assert.rejects(f.invoke("launcher:launch", {}), /维护|等待/);
  request.resolve({ connected: true });
  await updating;
  const download = f.calls.find(
    (call) => call.name === "steam.call" && call.args[0] === "download",
  );
  assert.equal(download.args[1], "123");
});

// main.cjs runs in its own vm realm: compare its arrays and objects by value.
const plain = (value) => JSON.parse(JSON.stringify(value));

test("library mods update and delete through the launcher download, never the Steam client", async (t) => {
  const f = await fixture(t);
  f.mods = [
    { id: "workshop:11", source: "workshop", origin: "library", remoteId: "11", canDelete: true, steamCopy: false },
    { id: "workshop:22", source: "workshop", origin: "library", remoteId: "22", canDelete: true, steamCopy: true },
  ];
  await f.invoke("mods:update", "workshop:11");
  assert.deepEqual(plain(f.calls.find((call) => call.name === "direct.download").args[0]), ["11"]);
  await f.invoke("mods:delete", "workshop:11");
  assert.deepEqual(plain(f.calls.find((call) => call.name === "direct.remove").args[0]), ["11"]);
  assert.equal(f.count("launcher.forgetMod"), 1);
  // Steam's own copy takes over, so playsets keep the entry.
  await f.invoke("mods:delete", "workshop:22");
  assert.equal(f.count("direct.remove"), 2);
  assert.equal(f.count("launcher.forgetMod"), 1);
  assert.equal(f.count("steam.call"), 0);
  // The scan sees the library lazily, and replacing library files waits for other file work.
  assert.equal(
    (await f.configs.launcher.getDownloadLibrary()).contentRoot,
    path.join(f.root, "downloads", "394360"),
  );
  assert.equal(typeof f.configs.direct.assertReplaceAllowed, "function");
  await f.configs.direct.assertReplaceAllowed();
  assert.equal(await f.configs.direct.resolveSystemProxy("https://api.steampowered.com/"), "DIRECT");
  // A running download blocks a launcher update install.
  f.flags.directBusy = true;
  await assert.rejects(f.invoke("update:install"), /启动器下载/);
});

test("launcher download IPC passes only plain arguments to the service", async (t) => {
  const f = await fixture(t);
  const state = await f.invoke("direct:state");
  assert.deepEqual(plain(state), { jobs: [] });
  await f.invoke("direct:download", ["1", "2"], { force: "yes", extra: 1 });
  assert.deepEqual(plain(f.calls.find((call) => call.name === "direct.download").args), [["1", "2"], { force: false }]);
  await f.invoke("direct:probe", { force: true });
  assert.deepEqual(plain(f.calls.find((call) => call.name === "direct.probeNetwork").args), [{ force: true }]);
  f.hooks["dialog.open"] = async () => ({ canceled: true, filePaths: [] });
  assert.equal(await f.invoke("direct:choose-library"), null);
  assert.equal(f.count("direct.setLibraryRoot"), 0);
  await assert.rejects(f.invoke("direct:open", "../x"), /ID 无效/);
  await f.invoke("direct:open", "123");
  assert.equal(f.calls.find((call) => call.name === "shell.path").args[0], path.join(f.root, "downloads", "394360", "123"));
});

test("收入仓库 copies each mod, switches the active playset in place and keeps going after a failure", async (t) => {
  const f = await fixture(t);
  f.repositoryRoot = path.join(f.root, "repository");
  const projectMod = (id) => "local:ironclad_project_" + id.split(":")[1] + ".mod";
  f.settings = {
    ...f.settings,
    activePlaysetId: "main",
    playsets: [
      {
        id: "main",
        name: "Main",
        modIds: ["workshop:1", "workshop:3"],
        modOrder: ["workshop:1", "workshop:2", "workshop:3", "local:other.mod"],
        modReferences: [
          { id: "workshop:1", name: "One", source: "workshop", remoteId: "1" },
          { id: "local:other.mod", name: "Other", source: "local", remoteId: null },
        ],
      },
      { id: "mp", name: "Multiplayer", modIds: ["workshop:1"], modOrder: ["workshop:1"], modReferences: [] },
    ],
  };
  f.hooks["projectUpstream.adoptionSource"] = async (id) => {
    if (id === "workshop:2") throw new Error("来源已变化");
    return {
      sourcePath: path.join(f.root, "content", id),
      sourceModId: id,
      descriptorText: 'name="x"',
      upstreamRef: { provider: "workshop", remoteId: id.split(":")[1], modId: id },
      checkSource: async () => {},
      name: "Mod\u0000 " + id,
      baselineKnown: id === "workshop:1",
      from: "library",
    };
  };
  f.hooks["projects.create"] = async (input) => ({
    id: "project-" + input.sourceModId,
    modId: projectMod(input.sourceModId),
    name: input.name,
    workPath: path.join(f.repositoryRoot, input.name),
  });
  const result = await f.invoke("projects:adopt-mods", {
    modIds: ["workshop:1", "workshop:2", "workshop:3", "workshop:1"],
  });
  assert.deepEqual(
    plain(result.results).map((item) => [item.modId, item.ok, item.error ?? null]),
    [
      ["workshop:1", true, null],
      ["workshop:2", false, "来源已变化"],
      ["workshop:3", true, null],
    ],
  );
  const created = f.calls.filter((call) => call.name === "projects.create").map((call) => call.args[0]);
  assert.deepEqual(
    created.map((input) => [input.name, input.baselineKnown, Object.keys(input).sort().join()]),
    [
      ["Mod workshop:1", true, "baselineKnown,checkSource,descriptorText,name,sourceModId,sourcePath,upstreamRef"],
      ["Mod workshop:3", false, "baselineKnown,checkSource,descriptorText,name,sourceModId,sourcePath,upstreamRef"],
    ],
  );
  const main = f.settings.playsets.find((item) => item.id === "main");
  assert.deepEqual(plain(main.modOrder), [projectMod("workshop:1"), "workshop:2", projectMod("workshop:3"), "local:other.mod"]);
  assert.deepEqual(plain(main.modIds), [projectMod("workshop:1"), projectMod("workshop:3")]);
  assert.deepEqual(plain(main.modReferences).map((ref) => ref.id), ["local:other.mod", projectMod("workshop:1"), projectMod("workshop:3")]);
  assert.deepEqual(plain(f.settings.playsets.find((item) => item.id === "mp").modOrder), ["workshop:1"]);
  assert.deepEqual(plain(result.replaced), ["workshop:1", "workshop:3"]);
  assert.equal(result.otherPlaysets, 1);
  assert.equal((await f.invoke("projects:get-mod-repository")).adoption, null);

  await assert.rejects(f.invoke("projects:adopt-mods", { modIds: [], extra: 1 }), /参数无效/);
  await assert.rejects(f.invoke("projects:adopt-mods", { modIds: [] }), /请选择/);
  f.repositoryRoot = null;
  await assert.rejects(f.invoke("projects:adopt-mods", { modIds: ["workshop:1"] }), /请先选择模组仓库位置/);
});

test("the repository folder comes from a native picker and never overlaps the download library", async (t) => {
  const f = await fixture(t);
  f.hooks["dialog.open"] = async () => ({ canceled: true, filePaths: [] });
  assert.equal(await f.invoke("projects:choose-mod-repository"), null);
  assert.equal(f.count("projects.setRepository"), 0);
  const chosen = path.join(f.root, "repository");
  f.hooks["dialog.open"] = async (_window, options) => {
    assert.deepEqual(plain(options.properties), ["openDirectory", "createDirectory"]);
    return { canceled: false, filePaths: [chosen] };
  };
  assert.equal((await f.invoke("projects:choose-mod-repository")).root, chosen);
  await f.invoke("projects:clear-mod-repository");
  assert.deepEqual(
    plain(f.calls.filter((call) => call.name === "projects.setRepository").map((call) => call.args[0])),
    [chosen, null],
  );
  f.flags.projectsBusy = true;
  await assert.rejects(f.invoke("projects:choose-mod-repository"), /等待完成/);
  f.flags.projectsBusy = false;

  f.repositoryRoot = chosen;
  assert.deepEqual(plain(await f.configs.direct.reservedRoots()), [chosen]);
  assert.deepEqual(plain(await f.configs.projects.reservedRoots()), [path.join(f.root, "downloads")]);
  assert.deepEqual(plain(await f.configs.launcher.getTrashRoots()), [chosen]);
  assert.equal(f.configs.projectUpstream.library.getLibrary !== undefined, true);

  // A project fetch waits for its own library download; only its copy step and
  // project file work block a library swap.
  await f.configs.direct.assertReplaceAllowed();
  f.flags.projectUpstreamBusy = true;
  await f.configs.direct.assertReplaceAllowed();
  f.flags.projectCapturing = true;
  assert.throws(() => f.configs.direct.assertReplaceAllowed(), /本地项目/);
  f.flags.projectCapturing = false;
  f.flags.projectsBusy = true;
  assert.throws(() => f.configs.direct.assertReplaceAllowed(), /本地项目/);
});

test("context delete respects source capabilities and running-game exclusion before native writes", async (t) => {
  const f = await fixture(t);
  f.mods = [
    { id: "local:owned.mod", source: "local", canDelete: true },
    { id: "pdx:123", source: "pdx", canDelete: false },
  ];
  await assert.rejects(f.invoke("mods:delete", "pdx:123"), /不能通过右键/);
  f.flags.gameRunning = true;
  await assert.rejects(f.invoke("mods:delete", "local:owned.mod"), /退出游戏/);
  assert.equal(f.count("launcher.removeLocalMod"), 0);
  f.flags.gameRunning = false;
  await f.invoke("mods:delete", "local:owned.mod");
  assert.equal(f.count("launcher.removeLocalMod"), 1);
});

test("instances:create accepts only directories from the latest onboarding snapshot", async (t) => {
  const f = await fixture(t);
  f.hooks["fs.readdir"] = async () => [];
  await f.invoke("onboarding:snapshot");
  await assert.rejects(
    f.invoke("instances:create", {
      name: "Other",
      gameDirectory: "C:\\\Games\\NotDiscovered",
    }),
    /版本实例配置无效/,
  );
  assert.equal(f.count("launcher.createGameInstance"), 0);
  assert.equal(f.count("dialog.open"), 0);
  const created = await f.invoke("instances:create", {
    name: "Old version",
    gameDirectory: "C:\\\Games\\HOI4 Old",
  });
  assert.equal(created.created, true);
  const createdCall = f.calls.find(
    (call) => call.name === "launcher.createGameInstance",
  ).args[0];
  assert.equal(createdCall.name, "Old version");
  assert.equal(
    path.resolve(createdCall.gameDirectory),
    path.resolve("C:/Games/HOI4 Old"),
  );
  assert.equal(f.count("dialog.open"), 0);
});

test("instance native selection reserves launch and file operations until cancel", async (t) => {
  const f = await fixture(t),
    dialogGate = gate(t);
  f.hooks["dialog.open"] = () => dialogGate.promise;
  const creating = f.invoke("instances:create", { name: "legacy" });
  await until(() => f.count("dialog.open") === 1);
  await assert.rejects(f.invoke("launcher:launch", {}), /切换|等待/);
  await assert.rejects(f.invoke("instances:switch", "default"), /切换|等待/);
  await assert.rejects(f.invoke("maintenance:clear", []), /切换|等待/);
  dialogGate.resolve({ canceled: true, filePaths: [] });
  assert.equal(await creating, null);
  await f.invoke("instances:switch", "default");
  assert.equal(f.count("launcher.switchGameInstance"), 1);
});

test("saved interface language updates native window and file dialog labels without extra scans", async (t) => {
  const f = await fixture(t);
  assert.equal(f.window.title, "IRONCLAD · 钢铁雄心 IV 启动器");
  assert.equal(f.count("launcher.getState"), 0);
  f.hooks["dialog.open"] = async () => ({ canceled: true, filePaths: [] });
  await f.invoke("launcher:choose");
  assert.equal(
    f.calls.find((call) => call.name === "dialog.open").args[1].title,
    "选择包含 hoi4.exe 的游戏文件夹",
  );
  f.settings.launcherPreferences.language = "en";
  f.settings.playsets = [{ id: "custom", name: "关闭启动器" }];
  const result = await f.invoke("launcher:state");
  assert.equal(result.settings, f.settings);
  assert.equal(result.settings.playsets[0].name, "关闭启动器");
  assert.equal(f.window.title, "IRONCLAD · Hearts of Iron IV Launcher");
  assert.equal(f.count("launcher.getState"), 1);
  f.hooks["launcher.exportPlayset"] = async () => ({ document: {} });
  const dialogs = [
    [
      "launcher:choose",
      [],
      "dialog.open",
      "Choose the game folder containing hoi4.exe",
    ],
    [
      "launcher:choose",
      [],
      "dialog.open",
      "Choose the game folder containing hoi4.exe",
    ],
    [
      "playsets:import-file",
      [],
      "dialog.open",
      "Import playset JSON",
      "Playset JSON",
    ],
    [
      "playsets:export-file",
      ["custom"],
      "dialog.save",
      "Export playset in official format",
      "Playset JSON",
    ],
    [
      "diagnostics:export",
      [],
      "dialog.save",
      "Export launcher diagnostics",
      "ZIP",
    ],
  ];
  for (const [channel, args, delegate, title, filter] of dialogs) {
    const before = f.count(delegate);
    assert.equal(await f.invoke(channel, ...args), null);
    assert.equal(f.count(delegate), before + 1);
    const options = f.calls.filter((call) => call.name === delegate).at(-1)
      .args[1];
    assert.equal(options.title, title);
    if (filter) {
      assert.equal(options.filters[0].name, filter);
      assert.deepEqual(Array.from(options.filters[0].extensions), [
        filter === "ZIP" ? "zip" : "json",
      ]);
    }
  }
  assert.equal(
    f.count("launcher.getState"),
    2,
    "only the existing diagnostics export should read state again",
  );
  assert.equal(f.count("launcher.saveSettings"), 0);
});

test("native language follows successful saved settings, including the game-directory branch, and survives failed saves", async (t) => {
  for (const withDirectory of [false, true]) {
    const f = await fixture(t),
      saveGate = gate(t);
    const patch = {
      launcherPreferences: { language: "en", closeOnLaunch: false },
      ...(withDirectory ? { gameDirectory: "D:\\设置\\原始目录" } : {}),
    };
    f.hooks["launcher.saveSettings"] = () => saveGate.promise;
    const saving = f.invoke("launcher:save", patch);
    await until(() => f.count("launcher.saveSettings") === 1);
    assert.equal(f.window.title, "IRONCLAD · 钢铁雄心 IV 启动器");
    const saved = { ...f.settings, ...patch };
    saveGate.resolve(saved);
    assert.equal(await saving, saved);
    assert.equal(f.window.title, "IRONCLAD · Hearts of Iron IV Launcher");
    assert.equal(
      f.calls.find((call) => call.name === "launcher.saveSettings").args[0],
      patch,
    );
    f.hooks["launcher.saveSettings"] = async () => {
      throw new Error("fixture save failed");
    };
    await assert.rejects(
      f.invoke("launcher:save", {
        ...patch,
        launcherPreferences: { language: "zh-hans", closeOnLaunch: false },
      }),
      /fixture save failed/,
    );
    assert.equal(f.window.title, "IRONCLAD · Hearts of Iron IV Launcher");
    assert.equal(f.count("launcher.getState"), 0);
    f.hooks["launcher.saveSettings"] = async () => ({
      ...saved,
      launcherPreferences: { language: "zh-hans", closeOnLaunch: false },
    });
    await f.invoke("launcher:save", patch);
    assert.equal(
      f.window.title,
      "IRONCLAD · 钢铁雄心 IV 启动器",
      "use the validated service result, not the requested preference",
    );
  }
});

test("English native dialogs preserve selected paths, imported and exported playsets, and raw diagnostic data", async (t) => {
  const f = await fixture(t);
  f.settings.launcherPreferences.language = "en";
  await f.invoke("launcher:state");
  const selectedPath = path.join(f.root, "关闭启动器", "设置.JSON");
  const document = {
    name: "关闭启动器",
    mods: [{ displayName: "设置", description: "甲，但乙 {0}" }],
  };
  const json = JSON.stringify(document);
  f.hooks["dialog.open"] = async () => ({
    canceled: false,
    filePaths: [selectedPath],
  });
  f.hooks["fs.stat"] = async (file) => {
    assert.equal(file, selectedPath);
    return { isFile: () => true, size: Buffer.byteLength(json) };
  };
  f.hooks["fs.readFile"] = async (file, encoding) => {
    assert.equal(file, selectedPath);
    assert.equal(encoding, "utf8");
    return json;
  };
  f.hooks["launcher.importPlayset"] = async (text) => text;
  assert.equal(await f.invoke("playsets:import-file"), json);
  const selected = await f.invoke("launcher:choose");
    f.hooks["dialog.save"] = async () => ({
    canceled: false,
    filePath: selectedPath,
  });
  f.hooks["launcher.exportPlayset"] = async () => ({
    document,
    omittedLocalMods: [],
  });
  f.hooks["fs.writeFile"] = async () => {};
  const exported = await f.invoke("playsets:export-file", "custom");
  assert.equal(exported.path, selectedPath);
  const savedPlayset = f.calls
    .filter((call) => call.name === "fs.writeFile")
    .at(-1);
  assert.equal(savedPlayset.args[0], selectedPath);
  assert.deepEqual(JSON.parse(savedPlayset.args[1]), document);
  assert.equal(
    f.calls.filter((call) => call.name === "dialog.save").at(-1).args[1]
      .defaultPath,
    "hoi4-playset.json",
  );
  const rawWarning = "无法读取模组描述文件：设置.mod";
  f.hooks["launcher.getState"] = async () => ({
    game: { found: true, directory: "D:\\关闭启动器" },
    paths: { userData: selectedPath },
    settings: f.settings,
    mods: [],
    dlc: { items: [] },
    warnings: [rawWarning],
  });
  await f.invoke("diagnostics:export");
  const diagnostics = f.calls
    .filter((call) => call.name === "fs.writeFile")
    .at(-1);
  const report = JSON.parse(diagnostics.args[1]);
  assert.equal(report.paths.userData, selectedPath);
  assert.equal(report.game.directory, "D:\\关闭启动器");
  assert.deepEqual(report.warnings, [rawWarning]);
  assert.equal(
    f.calls.filter((call) => call.name === "dialog.save").at(-1).args[1]
      .defaultPath,
    "IRONCLAD-diagnostics.zip",
  );
});

test("a diagnostic ZIP save failure reaches the caller without reporting success", async (t) => {
  const f = await fixture(t);
  f.hooks["dialog.save"] = async () => ({
    canceled: false,
    filePath: path.join(f.root, "logs.zip"),
  });
  f.hooks["fs.writeFile"] = async () => {
    throw new Error("fixture disk failure");
  };
  await assert.rejects(f.invoke("diagnostics:export"), /fixture disk failure/);
  assert.equal(f.count("fs.writeFile"), 1);
});

test("diagnostics exports one history snapshot and reports persistence failure with the live ring", async (t) => {
  const f = await fixture(t);
  const history = {
    schemaVersion: 1,
    directory: path.join(f.root, "userData", "logs"),
    limits: { maxFileBytes: 2097152, maxFiles: 3, maxPending: 64 },
    status: {
      available: false,
      reason: "timeout",
      closed: false,
      droppedEvents: 2,
      writeFailures: 1,
      issues: [{ code: "timeout" }],
    },
    files: [
      {
        name: "old.jsonl",
        sessionId: "old",
        part: 0,
        createdAt: "2026-10-28T00:00:00.000Z",
        truncated: true,
        events: [
          {
            at: "2026-10-28T00:00:00.000Z",
            action: "app:start",
            result: "ok",
            detail: "",
          },
        ],
      },
    ],
  };
  f.hooks["diagnostics.snapshot"] = async () => history;
  f.hooks["dialog.save"] = async () => ({
    canceled: false,
    filePath: path.join(f.root, "history.JSON"),
  });
  f.hooks["fs.writeFile"] = async () => {};
  await f.invoke("launcher:save", { launchMode: "debug" });
  await f.invoke("diagnostics:export");
  const saved = f.calls.filter((call) => call.name === "fs.writeFile").at(-1);
  const report = JSON.parse(saved.args[1]);
  assert.deepEqual(report.logHistory, history);
  assert.equal(f.count("diagnostics.snapshot"), 1);
  assert.ok(report.events.some((event) => event.action === "launcher:save"));
  assert.equal(
    f.configs.diagnostics.storageDirectory,
    path.join(f.root, "userData", "logs"),
  );
  assert.deepEqual(f.logEvents[0].action, "app:start");
});

test("ordinary IPC queues events without waiting for history IO and cancel export does not read logs", async (t) => {
  const f = await fixture(t);
  f.hooks["diagnostics.snapshot"] = async () => {
    throw new Error("must not read history");
  };
  const result = await f.invoke("launcher:save", { launchMode: "debug" });
  assert.equal(result.launchMode, "debug");
  assert.ok(f.logEvents.some((event) => event.action === "launcher:save"));
  assert.equal(await f.invoke("diagnostics:export"), null);
  assert.equal(f.count("diagnostics.snapshot"), 0);
  assert.equal(f.count("fs.writeFile"), 0);
});

test("coverage scanning reserves file operations while progress and cancellation stay available", async (t) => {
  const f = await fixture(t),
    pending = gate(t);
  f.hooks["coverage.scan"] = () => pending.promise;
  const scan = f.invoke("coverage:scan");
  await until(() => f.count("coverage.scan") === 1);
  await assert.rejects(
    f.invoke("launcher:save", { launchMode: "debug" }),
    /等待/,
  );
  await assert.rejects(f.invoke("launcher:launch"), /等待/);
  await assert.rejects(
    f.invoke("snapshots:create", { name: "reserved" }),
    /等待/,
  );
  await f.invoke("coverage:progress");
  await f.invoke("coverage:cancel");
  assert.equal(f.count("coverage.getProgress"), 1);
  assert.equal(f.count("coverage.cancel"), 1);
  pending.resolve({ id: "report" });
  assert.equal((await scan).id, "report");
  await f.invoke("coverage:evidence", "trusted-report", "trusted-evidence");
  const read = f.calls.find((item) => item.name === "coverage.readEvidence");
  assert.deepEqual(read.args, ["trusted-report", "trusted-evidence"]);
  assert.equal(
    f.logEvents.some((item) => item.action === "coverage:progress"),
    false,
  );
});

test("coverage and snapshot operations block each other before service invocation", async (t) => {
  const f = await fixture(t);
  f.flags.snapshotsBusy = true;
  await assert.rejects(f.invoke("coverage:scan"), /快照/);
  assert.equal(f.count("coverage.scan"), 0);
  f.flags.snapshotsBusy = false;
  f.flags.coverageBusy = true;
  await assert.rejects(f.invoke("snapshots:restore", "id"), /覆盖/);
  await assert.rejects(f.invoke("instances:switch", "other"), /覆盖/);
  assert.equal(f.count("snapshots.restore"), 0);
});

test("normal quit cancels Electron exit until the bounded log close settles, then reissues quit once", async (t) => {
  const f = await fixture(t);
  const drain = gate(t);
  f.hooks["diagnostics.close"] = () => drain.promise;
  const quitEvent = () => ({
    prevented: false,
    preventDefault() {
      this.prevented = true;
    },
  });
  const first = quitEvent();
  f.app.emit("will-quit", first);
  await until(() => f.count("diagnostics.close") === 1);
  assert.equal(first.prevented, true);
  assert.equal(f.quitRequested, undefined);
  const repeated = quitEvent();
  f.app.emit("will-quit", repeated);
  assert.equal(repeated.prevented, true);
  assert.equal(f.count("diagnostics.close"), 1);
  assert.equal(
    f.logEvents.filter((event) => event.action === "app:quit").length,
    1,
  );
  drain.resolve();
  await until(() => f.quitRequested);
  const final = quitEvent();
  f.app.emit("will-quit", final);
  assert.equal(final.prevented, false);
  assert.equal(f.quitCount, 1);
});

test("a log close failure still releases the normal quit gate", async (t) => {
  const f = await fixture(t);
  f.hooks["diagnostics.close"] = async () => {
    throw new Error("fixture log failure");
  };
  let prevented = false;
  f.app.emit("will-quit", {
    preventDefault() {
      prevented = true;
    },
  });
  await until(() => f.quitRequested);
  assert.equal(prevented, true);
  assert.equal(f.quitCount, 1);
});

