"use strict";

// Desktop integration (roadmap-3 contract 13). Windows-only behaviour is exercised with
// fake Electron objects; the "does nothing elsewhere" rule is tested explicitly.

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createDesktopIntegration,
  parseCommandLine,
  buildJumpList,
  jumpListOrder,
} = require("../electron/desktop-integration.cjs");

function fakes({ platform = "win32", focused = false, openGameLogs = null, t = (value) => value } = {}) {
  const notifications = [];
  const jumpLists = [];
  const trays = [];
  const menus = [];
  class FakeTray {
    constructor(icon) {
      this.icon = icon;
      this.handlers = {};
      trays.push(this);
    }
    on(event, handler) {
      this.handlers[event] = handler;
    }
    setToolTip(value) {
      this.tooltip = value;
    }
    setImage(value) {
      this.image = value;
    }
    popUpContextMenu(menu) {
      this.menu = menu;
    }
    destroy() {
      this.destroyed = true;
    }
  }
  class FakeNotification {
    static isSupported() {
      return true;
    }
    constructor(options) {
      this.options = options;
      this.handlers = {};
      notifications.push(this);
    }
    on(event, handler) {
      this.handlers[event] = handler;
    }
    show() {
      this.shown = true;
    }
  }
  const win = {
    visible: true,
    isDestroyed: () => false,
    isVisible: () => win.visible,
    isFocused: () => focused,
    isMinimized: () => false,
    hide: () => {
      win.visible = false;
    },
    show: () => {
      win.visible = true;
    },
    focus: () => {
      win.focused = true;
    },
  };
  const state = {
    settings: {
      playsets: [
        { id: "a", name: "甲", modIds: ["1", "2"] },
        { id: "b", name: "乙", modIds: ["3"] },
        { id: "c", name: "丙", modIds: [] },
      ],
      activePlaysetId: "b",
      launchMode: "normal",
      launcherPreferences: {},
    },
  };
  const records = [
    { playsetId: "b", launchedAt: "2026-12-01T10:00:00Z", purpose: "play" },
    { playsetId: "a", launchedAt: "2026-11-30T10:00:00Z", purpose: "play" },
  ];
  const integration = createDesktopIntegration({
    app: {
      setJumpList: (list) => jumpLists.push(list),
      quit: () => undefined,
    },
    Tray: FakeTray,
    Menu: { buildFromTemplate: (template) => menus.push(template) },
    Notification: FakeNotification,
    nativeImage: { createFromPath: (path) => path },
    getWindow: () => win,
    getState: async () => state,
    getLaunchRecords: async () => records,
    platform,
    icons: { normal: "tray.png", running: "tray-green.png" },
    locateTraySelect: null,
    openGameLogs,
    t,
  });
  return { integration, notifications, jumpLists, trays, menus, state, win };
}

test("command line arguments are parsed strictly", () => {
  assert.deepEqual(parseCommandLine(["x", "--ironclad-launch-playset=a-1"]), {
    kind: "launch-playset",
    playsetId: "a-1",
  });
  assert.deepEqual(parseCommandLine(["--ironclad-open=mods"]), {
    kind: "open",
    page: "mods",
  });
  assert.deepEqual(parseCommandLine(["--ironclad-task=check-workshop"]), {
    kind: "task",
    task: "check-workshop",
  });
  assert.equal(parseCommandLine(["--ironclad-open=settings"]), null);
  assert.equal(parseCommandLine(["--other=1"]), null);
  assert.equal(parseCommandLine([]), null);
});

test("the jump list sorts by recent launch and caps at five", () => {
  const playsets = Array.from({ length: 7 }, (_, index) => ({
    id: "p" + index,
    name: "P" + index,
    modIds: [],
  }));
  const records = [
    { playsetId: "p3", launchedAt: "2026-12-01T00:00:00Z" },
    { playsetId: "p1", launchedAt: "2026-12-02T00:00:00Z" },
  ];
  const order = jumpListOrder(playsets, records).map((entry) => entry.playset.id);
  assert.deepEqual(order.slice(0, 2), ["p1", "p3"]);
  assert.equal(order.length, 5);
});

test("a triage probe never counts as a recent launch", () => {
  const playsets = [{ id: "a", name: "甲", modIds: [] }];
  const order = jumpListOrder(playsets, [
    { playsetId: "a", launchedAt: "2026-12-01T00:00:00Z", purpose: "triage" },
  ]);
  assert.equal(order[0].at, 0);
});

test("the jump list carries the launch and task entries", () => {
  const list = buildJumpList({
    playsets: [{ id: "a", name: "甲", modIds: ["1"] }],
    records: [{ playsetId: "a", launchedAt: "2026-12-01T00:00:00Z" }],
    program: "C:/IRONCLAD.exe",
  });
  assert.equal(list[0].name, "启动播放集");
  assert.equal(list[0].items[0].description, "上次使用");
  assert.equal(list[0].items[0].args, "--ironclad-launch-playset=a");
  assert.deepEqual(
    list[1].items.map((item) => item.args),
    ["--ironclad-open=mods", "--ironclad-task=check-workshop"],
  );
});

test("applying the jump list uses the injected app", async (t) => {
  const { integration, jumpLists } = fakes();
  await integration.applyJumpList();
  assert.equal(jumpLists.length, 1);
  assert.equal(jumpLists[0][0].items[0].args, "--ironclad-launch-playset=b");
});

test("the tray menu is rebuilt before every popup", async (t) => {
  const { integration, trays, menus, state } = fakes();
  state.settings.launcherPreferences.trayWhileRunning = true;
  await integration.showTray();
  assert.equal(trays.length, 1);
  trays[0].handlers["right-click"]();
  trays[0].handlers["right-click"]();
  assert.equal(menus.length, 2);
  assert.equal(menus[1][0].label.startsWith("● 游戏运行中"), true);
  assert.equal(
    menus[1].some((item) => item.label === "游戏退出后恢复窗口" && item.type === "checkbox"),
    true,
  );
});

test("the tray is not created when the switch is off", async (t) => {
  const { integration, trays, state } = fakes();
  state.settings.launcherPreferences.trayWhileRunning = false;
  await integration.showTray();
  assert.equal(trays.length, 0);
});

test("notifications wait for the game to exit and merge per kind", async (t) => {
  const { integration, notifications, state } = fakes();
  state.settings.launcherPreferences.trayWhileRunning = true;
  await integration.showTray();
  await integration.notify("crash", { title: "游戏异常退出", body: "第一次" });
  await integration.notify("crash", { title: "游戏异常退出", body: "第二次" });
  await integration.notify("updates", { title: "创意工坊更新完成", body: "A" });
  assert.equal(notifications.length, 0);
  await integration.gameExited();
  assert.equal(notifications.length, 2);
  assert.deepEqual(
    notifications.map((item) => item.options.body),
    ["第二次", "A"],
  );
});

test("a focused window suppresses notifications", async (t) => {
  const { integration, notifications } = fakes({ focused: true });
  await integration.notify("crash", { title: "x", body: "y" });
  assert.equal(notifications.length, 0);
});

test("a switched-off notification is never sent", async (t) => {
  const { integration, notifications, state } = fakes();
  state.settings.launcherPreferences.notifyCrash = false;
  await integration.notify("crash", { title: "x", body: "y" });
  assert.equal(notifications.length, 0);
  await integration.notify("updates", { title: "x", body: "y" });
  assert.equal(notifications.length, 1);
});

test("the tray status block names the active playset and launch mode", async () => {
  const interpolate = (text, values) =>
    values
      ? text.replace(/\{(\d+)\}/g, (match, index) =>
          Object.hasOwn(values, index) ? String(values[index]) : match,
        )
      : text;
  const { integration, state } = fakes({ t: interpolate });
  state.settings.launcherPreferences.trayWhileRunning = true;
  state.settings.launchMode = "debug";
  await integration.showTray();
  const template = integration.trayMenuTemplate();
  assert.equal(template[0].label.startsWith("● 游戏运行中 · "), true);
  assert.doesNotMatch(template[0].label, /\{0\}/);
  assert.equal(template[1].label, "乙 · 调试模式");
});

test("the tray menu opens the game log folder through the injected handler", async () => {
  const opened = [];
  const { integration, state } = fakes({ openGameLogs: () => opened.push(true) });
  state.settings.launcherPreferences.trayWhileRunning = true;
  await integration.showTray();
  const item = integration
    .trayMenuTemplate()
    .find((entry) => entry.label === "打开游戏日志");
  assert.ok(item);
  item.click();
  assert.deepEqual(opened, [true]);
});

test("a kept tray returns to the idle icon and tooltip after the game exits", async () => {
  const { integration, trays, state } = fakes();
  state.settings.launcherPreferences.trayWhileRunning = true;
  state.settings.launcherPreferences.restoreOnGameExit = false;
  await integration.showTray();
  assert.equal(trays[0].icon, "tray-green.png");
  await integration.gameExited();
  assert.equal(trays[0].destroyed, undefined);
  assert.equal(trays[0].image, "tray.png");
  assert.equal(trays[0].tooltip, "IRONCLAD");
});

test("nothing happens off Windows", async (t) => {
  const { integration, jumpLists, trays, notifications } = fakes({ platform: "darwin" });
  await integration.applyJumpList();
  await integration.showTray();
  await integration.notify("crash", { title: "x", body: "y" });
  await integration.gameExited();
  assert.equal(integration.enabled, false);
  assert.equal(jumpLists.length, 0);
  assert.equal(trays.length, 0);
  assert.equal(notifications.length, 0);
});
