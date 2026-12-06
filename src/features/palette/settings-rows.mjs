// Central registry of the settings page rows (pages/settings.md section 3). The
// palette reads it to build "设置 › 组 › 行" entries; the page uses the same ids as
// data-setting attributes, so a jump can scroll and flash the exact row.

import { GAME_OPTION_LABELS } from "../../game-option-labels.mjs";

const STATIC_ROWS = [
  {
    id: "language",
    group: "general",
    label: "界面语言",
    hint: "只改变启动器界面，不改变游戏语言、模组名称或预设内容。",
  },
  {
    id: "launch-mode",
    group: "general",
    label: "默认启动模式",
    hint: "使用此游戏版本在官方配置中定义的启动参数。",
  },
  {
    id: "close-on-launch",
    group: "general",
    label: "启动游戏后关闭启动器",
    hint: "游戏进程创建成功后，自动关闭此窗口。",
  },
  {
    id: "tray-while-running",
    group: "general",
    label: "游戏运行时缩到托盘",
    hint: "游戏启动后隐藏窗口，只在托盘留一个图标。",
  },
  {
    id: "restore-on-exit",
    group: "general",
    label: "游戏退出后恢复窗口",
    hint: "游戏退出时自动显示启动器。",
  },
  {
    id: "rerun-onboarding",
    group: "general",
    label: "重新运行首次启动引导",
    hint: "按当前状态再走一遍三步引导，已有的播放集不会被覆盖。",
  },
  {
    id: "mod-backup",
    group: "general",
    label: "模组配置备份",
    hint: "应用模组、DLC 和游戏设置前自动备份，启动失败时恢复。",
  },
  {
    id: "ui-scale",
    group: "general",
    label: "界面缩放",
    hint: "在系统缩放之外单独调整，只影响 IRONCLAD。",
  },
  {
    id: "notifyCrash",
    group: "general",
    label: "游戏异常退出",
    hint: "附带退出码，点开可以直接排查",
  },
  {
    id: "notifyUpdates",
    group: "general",
    label: "创意工坊更新完成",
    hint: "下次启动前会列出变化",
  },
  {
    id: "notifyReady",
    group: "general",
    label: "可以开始游戏了",
    hint: "等待下载的模组下载完成时提醒",
  },
  {
    id: "game-directory",
    group: "game",
    label: "游戏安装",
    hint: "选择包含 hoi4.exe 的钢铁雄心 IV 安装目录。",
  },
  {
    id: "game-versions",
    group: "game",
    label: "版本隔离",
    hint: "每个版本各自保存播放集、DLC 选择和游戏设置；Steam 创意工坊内容仍然共享。",
  },
  {
    id: "steam-client",
    group: "steam",
    label: "Steam 客户端",
    hint: "连接正在运行的 Steam 客户端后，可以浏览、订阅和更新创意工坊模组。",
  },
  {
    id: "checkWorkshopBeforeLaunch",
    group: "steam",
    label: "启动游戏前检查创意工坊更新",
    hint: "有更新没下载完时，启动区会提示等待。",
  },
  {
    id: "autoAddSubscribed",
    group: "steam",
    label: "新订阅的模组自动加入当前播放集",
    hint: "关闭时只放进模组库，由你决定加到哪个播放集。",
  },
  {
    id: "userData",
    group: "storage",
    label: "游戏用户目录 / 本地模组",
    hint: "当前版本实例的存档、模组登记与本地模组目录。",
  },
  {
    id: "workshopContent",
    group: "storage",
    label: "Steam 创意工坊模组",
    hint: "Steam 下载的创意工坊内容目录。",
  },
  {
    id: "settings",
    group: "storage",
    label: "启动器设置 / 播放集",
    hint: "启动器设置文件与播放集数据所在位置。",
  },
  {
    id: "launcher-update",
    group: "maintenance",
    label: "启动器更新",
    hint: "从 GitHub 正式版检查更新，下载后先校验再安装。",
  },
  {
    id: "cache-backup",
    group: "maintenance",
    label: "缓存备份",
    hint: "清理前先将选中内容移入备份。游戏运行时暂不执行清理或恢复。",
  },
  {
    id: "deleted-mods",
    group: "maintenance",
    label: "已删除的本地模组",
    hint: "删除本地模组时会把文件移到这里，可以恢复或彻底删除。",
  },
  {
    id: "diagnostics-export",
    group: "maintenance",
    label: "导出诊断",
    hint: "生成脱敏的诊断 ZIP，包含报告和最近的日志。",
  },
];

export const SETTINGS_GROUPS = Object.freeze({
  general: "常规",
  game: "游戏",
  steam: "Steam",
  storage: "存储",
  maintenance: "维护",
});

export function settingsRows(state) {
  const rows = STATIC_ROWS.map((row) => ({ ...row }));
  const scale = state?.settings?.launcherPreferences?.uiScale ?? 100;
  const scaleRow = rows.find((row) => row.id === "ui-scale");
  if (scaleRow) {
    scaleRow.hint = "当前 {0}%";
    scaleRow.hintValues = [scale];
  }
  const seen = new Set(rows.map((row) => row.id));
  for (const category of state?.gameOptions?.layout || []) {
    for (const setting of category?.settings || []) {
      if (!setting?.name) continue;
      const id = "game-option." + setting.name;
      if (seen.has(id)) continue;
      seen.add(id);
      rows.push({
        id,
        group: "game",
        label: GAME_OPTION_LABELS[setting.name] || setting.label || setting.name,
        hint: "游戏内设置",
      });
    }
  }
  return rows;
}
