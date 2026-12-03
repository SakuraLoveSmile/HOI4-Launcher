"use strict";

// Desktop integration (roadmap-3 contract 13). Everything Electron-specific is injected
// so the behaviour can be tested with fakes, and so the module is inert off Windows.

const DESKTOP_DEFAULTS = Object.freeze({
  trayWhileRunning: false,
  restoreOnGameExit: true,
  notifyCrash: true,
  notifyUpdates: true,
  notifyReady: true,
});

const PREFIX = {
  playset: "--ironclad-launch-playset=",
  open: "--ironclad-open=",
  task: "--ironclad-task=",
};

// Contract 13.1: strict, unknown arguments are ignored.
function parseCommandLine(argv = []) {
  for (const raw of argv) {
    if (typeof raw !== "string") continue;
    if (raw.startsWith(PREFIX.playset)) {
      const id = raw.slice(PREFIX.playset.length);
      if (/^[\w-]{1,120}$/.test(id)) return { kind: "launch-playset", playsetId: id };
      continue;
    }
    if (raw.startsWith(PREFIX.open)) {
      const page = raw.slice(PREFIX.open.length);
      if (page === "mods") return { kind: "open", page };
      continue;
    }
    if (raw.startsWith(PREFIX.task)) {
      const task = raw.slice(PREFIX.task.length);
      if (task === "check-workshop") return { kind: "task", task };
      continue;
    }
  }
  return null;
}

// Jump list order (contract 6.1): playsets by their newest launch, never-launched last.
function jumpListOrder(playsets, records) {
  const last = new Map();
  for (const record of records || []) {
    if (!record?.playsetId) continue;
    if (record.purpose === "triage") continue;
    const at = Date.parse(record.launchedAt || record.startedAt || "");
    if (!Number.isFinite(at)) continue;
    if (!last.has(record.playsetId) || last.get(record.playsetId) < at)
      last.set(record.playsetId, at);
  }
  return [...playsets]
    .map((playset, index) => ({ playset, index, at: last.get(playset.id) || 0 }))
    .sort((a, b) => b.at - a.at || a.index - b.index)
    .slice(0, 5);
}

function buildJumpList({ playsets = [], records = [], program }) {
  const recent = jumpListOrder(playsets, records);
  const items = recent.map(({ playset, at }) => ({
    type: "task",
    title: playset.name,
    description: at
      ? t_relativeNewest(recent, playset.id)
        ? "上次使用"
        : playset.modIds.length + " 个模组"
      : playset.modIds.length + " 个模组",
    program,
    args: PREFIX.playset + playset.id,
  }));
  return [
    { name: "启动播放集", items },
    {
      name: "任务",
      items: [
        { type: "task", title: "打开模组管理", program, args: PREFIX.open + "mods" },
        {
          type: "task",
          title: "检查创意工坊更新",
          program,
          args: PREFIX.task + "check-workshop",
        },
      ],
    },
  ];
}

function t_relativeNewest(recent, id) {
  return recent.length > 0 && recent[0].playset.id === id;
}

function createDesktopIntegration({
  app,
  Tray,
  Menu,
  Notification,
  nativeImage,
  getWindow,
  getState,
  getLaunchRecords,
  t = (value) => value,
  platform = process.platform,
  icons = {},
  now = () => Date.now(),
  locateTraySelect = null,
  handleAction = null,
  openGameLogs = null,
} = {}) {
  const enabled = platform === "win32";
  let tray = null;
  let running = false;
  let queued = [];
  let lastUpdateFlush = 0;
  let updateBatch = null;
  let startedAt = null;
  let lastState = null;

  const prefs = async () => {
    const state = await getState();
    lastState = state;
    return { ...DESKTOP_DEFAULTS, ...(state?.settings?.launcherPreferences || {}) };
  };

  async function applyJumpList() {
    if (!enabled || !app?.setJumpList) return null;
    const state = await getState();
    const records = await getLaunchRecords({ limit: 100 });
    const list = buildJumpList({
      playsets: state?.settings?.playsets || [],
      records: records || [],
      program: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath,
    });
    app.setJumpList(list);
    return list;
  }

  function hideWindow() {
    const win = getWindow?.();
    if (win && !win.isDestroyed?.()) win.hide();
  }

  function showWindow(focus = true) {
    const win = getWindow?.();
    if (!win || win.isDestroyed?.()) return null;
    if (win.isMinimized?.()) win.restore?.();
    win.show?.();
    if (focus) win.focus?.();
    return win;
  }

  function trayMenuTemplate() {
    const options = [];
    options.push({
      label: running
        ? t("● 游戏运行中 · {0}", { 0: elapsed() })
        : t("游戏已退出"),
      enabled: false,
    });
    if (running) {
      const settings = lastState?.settings;
      const playset = (settings?.playsets || []).find(
        (item) => item.id === settings?.activePlaysetId,
      );
      options.push({
        label: t("{0} · {1}", {
          0: playset?.name || "",
          1: settings?.launchMode === "debug" ? t("调试模式") : t("标准模式"),
        }),
        enabled: false,
      });
    }
    options.push({ type: "separator" });
    options.push({ label: t("显示 IRONCLAD"), click: () => showWindow(true) });
    options.push({
      label: t("打开游戏日志"),
      click: () => {
        void openGameLogs?.();
      },
    });
    options.push({
      label: t("游戏退出后恢复窗口"),
      type: "checkbox",
      checked: Boolean(lastPrefs?.restoreOnGameExit ?? true),
      click: (item) => toggleRestore(item.checked),
    });
    options.push({ type: "separator" });
    options.push({ label: t("退出 IRONCLAD"), click: () => app?.quit?.() });
    return options;
  }

  let lastPrefs = null;

  function elapsed() {
    const total = Math.max(0, Math.floor((now() - (startedAt || now())) / 1000));
    const hours = String(Math.floor(total / 3600)).padStart(2, "0");
    const minutes = String(Math.floor((total % 3600) / 60)).padStart(2, "0");
    const seconds = String(total % 60).padStart(2, "0");
    return hours + ":" + minutes + ":" + seconds;
  }

  async function toggleRestore(value) {
    lastPrefs = { ...(lastPrefs || {}), restoreOnGameExit: Boolean(value) };
    await locateTraySelect?.({ restoreOnGameExit: Boolean(value) });
  }

  async function showTray() {
    if (!enabled || tray || !Tray) return null;
    const preferences = await prefs();
    lastPrefs = preferences;
    if (!preferences.trayWhileRunning) return null;
    running = true;
    startedAt = now();
    tray = new Tray(iconFor("running"));
    tray.setToolTip?.(t("IRONCLAD · 游戏运行中"));
    // Rebuild before every popup: the native menu does not refresh itself (13.2).
    tray.on?.("right-click", () => {
      tray?.popUpContextMenu?.(Menu.buildFromTemplate(trayMenuTemplate()));
    });
    tray.on?.("click", () => showWindow(true));
    return tray;
  }

  async function gameExited() {
    running = false;
    startedAt = null;
    const preferences = lastPrefs || (await prefs());
    if (tray && preferences.restoreOnGameExit !== false) {
      showWindow(true);
      tray.destroy?.();
      tray = null;
    } else if (tray) {
      // Contract 13.2: the kept tray returns to the idle icon and tooltip.
      tray.setImage?.(iconFor("normal"));
      tray.setToolTip?.(t("IRONCLAD"));
      return getState?.().then(
        (state) => {
          lastState = state;
          flush();
        },
        () => flush(),
      );
    }
    flush();
  }

  function iconFor(kind) {
    const path = icons[kind] || icons.normal || "";
    return nativeImage?.createFromPath?.(path) || path;
  }

  function canNotify(kind, preferences) {
    if (kind === "crash") return preferences.notifyCrash !== false;
    if (kind === "updates") return preferences.notifyUpdates !== false;
    return preferences.notifyReady !== false;
  }

  function focused() {
    const win = getWindow?.();
    if (!win || win.isDestroyed?.()) return false;
    if (win.isVisible?.() === false) return false;
    return Boolean(win.isFocused?.());
  }

  // Contract 13.3: nothing pops up while the game runs; the same kind merges into one.
  function deliver(kind, payload) {
    if (!enabled || !Notification) return null;
    if (typeof Notification.isSupported === "function" && !Notification.isSupported())
      return null;
    const notification = new Notification({
      title: payload.title,
      body: payload.body,
    });
    notification.on?.("click", () => {
      showWindow(true);
      payload.onClick?.();
    });
    notification.show?.();
    return notification;
  }

  async function notify(kind, payload) {
    const preferences = lastPrefs || (await prefs());
    if (!canNotify(kind, preferences)) return null;
    if (running) {
      queued = [...queued.filter((item) => item.kind !== kind), { kind, payload }];
      return null;
    }
    if (focused()) return null;
    if (kind === "updates") {
      const time = now();
      if (updateBatch && time - lastUpdateFlush < 60_000) {
        updateBatch.payload = payload;
        return null;
      }
      lastUpdateFlush = time;
      updateBatch = { payload };
    }
    return deliver(kind, payload);
  }

  function flush() {
    if (!queued.length) return [];
    const pending = queued;
    queued = [];
    return pending.map((item) => deliver(item.kind, item.payload));
  }

  // Contract 13.3: notification clicks and jump-list commands move the renderer.
  function navigate(payload) {
    if (!payload) return;
    showWindow(true);
    const win = getWindow?.();
    win?.webContents?.send?.("desktop:navigate", payload);
  }

  // Contract 13.1: returns true when the arguments were a launcher command.
  function handleCommandLine(argv) {
    const action = parseCommandLine(argv);
    if (!action) return false;
    if (handleAction) void handleAction(action);
    return true;
  }

  function destroy() {
    tray?.destroy?.();
    tray = null;
    queued = [];
  }

  return {
    enabled,
    applyJumpList,
    handleCommandLine,
    navigate,
    parseCommandLine,
    buildJumpList: (extra) => buildJumpList(extra),
    showWindow,
    hideWindow,
    showTray,
    gameExited,
    notify,
    flush,
    destroy,
    trayMenuTemplate,
    // Test hooks: the fakes need to observe what would be shown.
    get trayInstance() {
      return tray;
    },
  };
}

module.exports = {
  createDesktopIntegration,
  parseCommandLine,
  buildJumpList,
  jumpListOrder,
  DESKTOP_DEFAULTS,
};
