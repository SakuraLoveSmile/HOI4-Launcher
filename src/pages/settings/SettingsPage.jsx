import React, { useEffect, useRef } from "react";
import { Gamepad2, HardDrive, Settings2, User, Wrench } from "lucide-react";
import { useI18n } from "../../i18n.jsx";
import { useRememberedView } from "../../view-state.js";
import { version as launcherVersion } from "../../../package.json";
import { flashElement, revealSetting } from "../../ui/flash.js";
import GeneralSettings from "./GeneralSettings.jsx";
import GameSettings from "./GameSettings.jsx";
import SteamSettings from "./SteamSettings.jsx";
import StorageSettings from "./StorageSettings.jsx";
import MaintenanceSettings from "./MaintenanceSettings.jsx";
import "./settings.css";

const GROUPS = [
  ["general", "常规", "语言、启动偏好", Settings2],
  ["game", "游戏", "安装目录、版本隔离、游戏内设置", Gamepad2],
  ["steam", "Steam", "客户端连接、创意工坊、启动器下载", User],
  ["storage", "存储", "本地资料、模组仓库与下载库", HardDrive],
  ["maintenance", "维护", "更新、缓存、诊断", Wrench],
];

// 设置 (docs/ui-refactor/pages/settings.md): five groups behind a left nav, one screen each.
export default function SettingsPage({ app }) {
  const { t } = useI18n();
  const [view, setView] = useRememberedView("settings", { group: "general" });
  const params = app.pageParams || {};
  const handledParams = useRef(null);
  useEffect(() => {
    // openPage("settings", { group }) jumps straight to a group (e.g. the dock's 去处理).
    if (params.group) setView({ group: params.group });
    // A focus target arrives from the command palette. Page params are a fresh object
    // on every openPage call, so running the same command again flashes again; manual
    // group switches do not replay it.
    if (!params.focus || handledParams.current === params) return undefined;
    handledParams.current = params;
    let tries = 0;
    let timer = null;
    const attempt = () => {
      const node = revealSetting(params.focus);
      if (!node) {
        if (tries++ < 30) timer = setTimeout(attempt, 50);
        return;
      }
      node.scrollIntoView?.({ block: "center" });
      flashElement(node);
    };
    timer = setTimeout(attempt, 0);
    return () => clearTimeout(timer);
  }, [params, setView]);
  const group = GROUPS.some(([id]) => id === view.group)
    ? view.group
    : "general";
  const content = {
    general: GeneralSettings,
    game: GameSettings,
    steam: SteamSettings,
    storage: StorageSettings,
    maintenance: MaintenanceSettings,
  };
  const Content = content[group];
  return (
    <div className="settings-page">
      <div className="settings-layout">
        <nav className="settings-nav" aria-label={t("设置分组")}>
          {GROUPS.map(([id, name, hint, Icon]) => (
            <button
              key={id}
              type="button"
              className="settings-nav__item"
              data-group={id}
              aria-current={group === id ? "true" : undefined}
              onClick={() => setView({ group: id })}
            >
              <Icon aria-hidden="true" />
              <span className="settings-nav__text">
                <span className="settings-nav__name">{t(name)}</span>
                <span className="settings-nav__hint">{t(hint)}</span>
              </span>
            </button>
          ))}
        </nav>
        <div className="settings-content">
          <Content app={app} />
          <p className="settings-footer">
            {t(
              "IRONCLAD {0} · 与 Paradox Interactive 无关联。游戏及模组版权归各自所有者所有。",
              { 0: launcherVersion },
            )}
          </p>
        </div>
      </div>
    </div>
  );
}
