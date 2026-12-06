import React from "react";
import { FolderOpen, Search } from "lucide-react";
import Dialog from "../../ui/Dialog.jsx";
import GameInstances from "../../GameInstances.jsx";
import { GameOptionsPanel } from "../../ParityPanels.jsx";
import { api } from "../../app/env.js";
import { useI18n } from "../../i18n.jsx";

// 设置 › 游戏 (pages/settings.md 3.2): install folder, version isolation, in-game options.
export default function GameSettings({ app }) {
  const { t } = useI18n();
  const {
    chooseDirectory,
    isBusy,
    launchPending,
    perform,
    persist,
    refresh,
    setState,
    settings,
    state,
    storageState,
  } = app;
  const blocked =
    isBusy || storageState?.busy || storageState?.recoveryRequired;
  return (
    <>
      <section className="settings-card" aria-labelledby="settings-install">
        <div className="settings-card__head">
          <h2 id="settings-install">{t("游戏安装")}</h2>
          <span
            className={
              state.game.found ? "ui-pill ui-pill--ok" : "ui-pill ui-pill--warn"
            }
          >
            {state.game.found ? t("已找到游戏") : t("未找到游戏")}
          </span>
        </div>
        <p className="settings-card__note">
          {t("选择包含 hoi4.exe 的钢铁雄心 IV 安装目录。")}
        </p>
        <div className="settings-row" data-setting="game-directory">
          <div className="settings-path">
            <code title={settings.gameDirectory} translate="no">
              {settings.gameDirectory || t("尚未配置游戏目录")}
            </code>
            <button
              type="button"
              className="ui-btn ui-btn--sm"
              disabled={blocked}
              onClick={chooseDirectory}
            >
              <FolderOpen aria-hidden="true" size={14} />
              {t("选择目录")}
            </button>
            <button
              type="button"
              className="ui-btn ui-btn--sm"
              disabled={blocked}
              onClick={() => refresh(true)}
            >
              <Search aria-hidden="true" size={14} />
              {t("自动检测")}
            </button>
          </div>
        </div>
      </section>
      <section
        className="settings-card"
        aria-labelledby="settings-instances"
        data-setting="game-versions"
      >
        <div className="settings-card__head">
          <h2 id="settings-instances">{t("版本隔离")}</h2>
        </div>
        <p className="settings-card__note">
          {t(
            "每个版本各自保存播放集、DLC 选择和游戏设置；Steam 创意工坊内容仍然共享。",
          )}
        </p>
        <div className="settings-stack">
          <GameInstances
            state={state}
            api={api}
            perform={perform}
            onState={setState}
            busy={blocked || launchPending}
            Dialog={Dialog}
          />
        </div>
      </section>
      <section className="settings-card" aria-labelledby="settings-ingame">
        <div className="settings-card__head">
          <h2 id="settings-ingame">{t("游戏内设置")}</h2>
        </div>
        <p className="settings-card__note">
          {t("点击启动时写入 pdx_settings：只改你动过的项，原文件先备份。")}
        </p>
        <div className="settings-form">
          <GameOptionsPanel
            state={state}
            api={api}
            persist={persist}
            busy={isBusy}
          />
        </div>
      </section>
    </>
  );
}
