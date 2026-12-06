import {
  Bug,
  FileText,
  FlaskConical,
  Folder,
  FolderOpen,
  Languages,
  Layers3,
  Package,
  Play,
  RefreshCw,
  Settings,
  Undo2,
} from "lucide-react";
import nav from "../../app/nav-items.js";
import workshopFilters from "../../workshop-filters.json";
import {
  SETTINGS_GROUPS,
  settingsRows,
} from "./settings-rows.mjs";

// Command registry (roadmap-3 contract 11.2). Every entry carries its own label, the
// subtitle built from state, an optional shortcut and a run() that works with the app
// bag. Nothing here touches settings directly: actions go through the same functions
// the UI uses, so undo toasts and busy state behave identically.

const relative = (iso) => {
  if (!iso) return "";
  const diff = Date.now() - Date.parse(iso);
  if (!Number.isFinite(diff) || diff < 0) return "";
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "刚刚";
  if (minutes < 60) return minutes + " 分钟前";
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + " 小时前";
  return Math.floor(hours / 24) + " 天前";
};

const folderTail = (value, depth = 2) => {
  const parts = String(value || "")
    .split(/[\\/]/)
    .filter(Boolean);
  return parts.slice(-depth).join("/");
};

export function buildCommands(ctx) {
  const { t, state, settings, active, canLaunch } = ctx;
  const playsets = settings?.playsets || [];
  const mods = state?.mods || [];
  const running = Boolean(state?.launchStatus?.running);
  const triage = ctx.triage;
  const triaging = triage?.status === "running";
  const enabledCount = active?.modIds?.length || 0;
  const actions = [];

  const add = (entry) => actions.push(entry);

  add({
    id: "action.launch",
    label: t("启动游戏"),
    text: t("启动游戏"),
    icon: Play,
    shortcut: "Ctrl+Enter",
    sub: canLaunch
      ? t("{0} · {1}", {
          0: active?.name || "",
          1:
            settings?.launchMode === "debug" ? t("调试模式") : t("标准模式"),
        })
      : t("无法启动：{0}", { 0: ctx.launchBlocker || "" }),
    run: () => (canLaunch ? ctx.launch?.() : ctx.openPage?.(ctx.blockerPage || "mods")),
  });

  add({
    id: "action.launch-debug",
    label: t("以调试模式启动"),
    text: t("以调试模式启动"),
    icon: Bug,
    sub: t("附带 -debug 参数，崩溃时保留完整日志"),
    when: canLaunch,
    run: async () => {
      await ctx.saveSettings?.({ launchMode: "debug" });
      await ctx.launch?.(true);
    },
  });

  add({
    id: "action.switch-playset",
    label: t("切换播放集"),
    text: t("切换播放集"),
    icon: Layers3,
    shortcut: "Ctrl+P",
    when: () => !triaging,
    run: () => ctx.openDockPlayset?.(),
  });

  add({
    id: "action.steam-updates",
    label: t("检查创意工坊更新"),
    text: t("检查创意工坊更新"),
    icon: RefreshCw,
    sub: state?.steam?.lastCheckedAt
      ? t("上次检查：{0}", { 0: relative(state.steam.lastCheckedAt) })
      : "",
    when: () => Boolean(state?.steam?.connected ?? ctx.steamConnected),
    run: () => ctx.refreshSteam?.(),
  });

  add({
    id: "action.translation",
    label: t("只看汉化模组"),
    text: t("只看汉化模组"),
    icon: Languages,
    sub: t("在模组管理里按“汉化”筛选"),
    run: () => ctx.openPage?.("mods", { category: "translation" }),
  });

  add({
    id: "action.undo",
    label: t("撤销上一步"),
    text: t("撤销上一步"),
    icon: Undo2,
    shortcut: "Ctrl+Z",
    sub: ctx.undoNotice || "",
    when: () => Boolean(ctx.undoNotice),
    run: () => ctx.undo?.(),
  });

  add({
    id: "action.game-logs",
    label: t("打开游戏日志"),
    text: t("打开游戏日志"),
    icon: FileText,
    sub: state?.game?.found
      ? t("{0} · {1}更新", {
          0: state?.logs?.latestName || t("Hearts of Iron IV/logs"),
          1: relative(state?.logs?.latestAt),
        })
      : t("Hearts of Iron IV/logs"),
    when: () => state?.game?.found,
    run: () => ctx.api?.openSystemFolder?.("gameLogs"),
  });

  add({
    id: "action.mod-folder",
    label: t("打开模组文件夹"),
    text: t("打开模组文件夹"),
    icon: FolderOpen,
    sub: folderTail(state?.paths?.userData ? state.paths.userData + "/mod" : ""),
    when: () => state?.game?.found,
    run: () => ctx.api?.openSystemFolder?.("localMods"),
  });

  add({
    id: "action.language",
    label: t("切换界面语言"),
    text: t("切换界面语言"),
    icon: Languages,
    sub: t("当前：{0}", { 0: ctx.languageName || "" }),
    run: () => ctx.openPage?.("settings", { group: "general", focus: "language" }),
  });

  add({
    id: "action.triage",
    label: triaging ? t("回到崩溃排查") : t("找出导致崩溃的模组"),
    text: t("找出导致崩溃的模组"),
    icon: FlaskConical,
    sub: triaging
      ? t("第 {0} 轮", { 0: ctx.triageRound || 1 })
      : t("{0} · {1} 个已启用模组", {
          0: active?.name || "",
          1: enabledCount,
        }),
    when: () => enabledCount > 0,
    run: () => ctx.openPage?.("triage"),
  });

  const pages = nav.map((item, index) => ({
    id: "page." + item.id,
    label: t(item.label),
    text: t(item.label),
    icon: item.icon,
    shortcut: "Alt+" + (index + 1),
    group: "pages",
    run: () => ctx.openPage?.(item.id),
  }));

  const categoryPages = workshopFilters.categories
    .filter(([id]) => id)
    .map(([id, label]) => ({
      id: "page.discover." + id,
      label: t("发现模组 › {0}", { 0: label }),
      text: t("发现模组 › {0}", { 0: label }) + " " + label,
      icon: Settings,
      group: "pages",
      sub: t("按“{0}”分类浏览创意工坊", { 0: label }),
      run: () => ctx.openPage?.("discover", { category: id }),
    }));

  const settingPages = settingsRows(state).map((row) => {
    const groupLabel = SETTINGS_GROUPS[row.group] || row.group;
    const hint = row.hintValues
      ? t(
          row.hint,
          Object.fromEntries(row.hintValues.map((value, index) => [index, value])),
        )
      : t(row.hint);
    return {
      id: "setting." + row.group + "." + row.id,
      label: t("设置 › {0} › {1}", {
        0: t(groupLabel),
        1: t(row.label),
      }),
      text: t(row.label) + " " + hint + " " + t(groupLabel),
      icon: Settings,
      group: "pages",
      sub: hint,
      run: () =>
        ctx.openPage?.("settings", { group: row.group, focus: row.id }),
    };
  });

  const playsetEntries = (triaging ? [] : playsets)
    .slice()
    .sort((a, b) => {
      if (a.id === active?.id) return -1;
      if (b.id === active?.id) return 1;
      return String(a.name).localeCompare(String(b.name), "zh");
    })
    .map((playset) => ({
      id: "playset." + playset.id,
      label: playset.name,
      text: playset.name + " " + t("切换到{0}", { 0: playset.name }),
      icon: Layers3,
      group: "playsets",
      sub: t("{0} 个模组", { 0: (playset.modIds || []).length }),
      run: () => ctx.switchPlayset?.(playset.id),
    }));

  const modEntries = mods.slice(0, 2000).map((mod) => ({
    id: "mod." + mod.id,
    label: mod.name,
    text: mod.name,
    icon: mod.source === "workshop" ? Package : Folder,
    group: "mods",
    sub: (active?.modIds || []).includes(mod.id)
      ? t("{0} · 在“{1}”里", { 0: ctx.sourceName(mod.source), 1: active?.name || "" })
      : t("{0} · 不在当前播放集", { 0: ctx.sourceName(mod.source) }),
    run: () => ctx.openPage?.("mods", { focusModId: mod.id }),
  }));

  return [
    {
      id: "actions",
      // `when` may be a function or a ready-made boolean (the launch action knows its
      // own state); calling a boolean threw and took the whole panel down before.
      entries: actions.filter((entry) =>
        typeof entry.when === "function"
          ? entry.when()
          : entry.when !== false,
      ),
    },
    { id: "pages", entries: [...pages, ...categoryPages, ...settingPages] },
    { id: "playsets", entries: playsetEntries },
    { id: "mods", entries: modEntries },
  ];
}
