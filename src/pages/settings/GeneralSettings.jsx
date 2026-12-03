import React, { useEffect, useState } from "react";
import { api } from "../../app/env.js";
import { LanguagePanel } from "../../i18n.jsx";
import { useI18n } from "../../i18n.jsx";
import Switch from "../../ui/Switch.jsx";
import { openPage } from "../../app/navigation.js";

// 设置 › 常规 (pages/settings.md 3.1): interface language, launch preferences and the
// desktop-notification card added with desktop integration (contract 13.4).
const NOTIFICATIONS = [
  ["notifyCrash", "游戏异常退出", "附带退出码，点开可以直接排查"],
  ["notifyUpdates", "创意工坊更新完成", "下次启动前会列出变化"],
  ["notifyReady", "可以开始游戏了", "等待下载的模组下载完成时提醒"],
];

export default function GeneralSettings({ app }) {
  const { t } = useI18n();
  const { isBusy, persist, settings } = app;
  const preferences = settings.launcherPreferences || {};
  const uiScale = preferences.uiScale ?? 100;
  const [workArea, setWorkArea] = useState(null);
  useEffect(() => {
    let alive = true;
    api
      .getRuntimeInfo?.()
      .then((info) => alive && setWorkArea(info?.workArea || null))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const update = (patch) =>
    persist({ launcherPreferences: { ...preferences, ...patch } });
  return (
    <>
      {/* LanguagePanel carries its own heading; the card only supplies the frame. */}
      <section className="settings-card" aria-label={t("启动器语言")}>
        <div className="settings-stack">
          <LanguagePanel settings={settings} persist={persist} busy={isBusy} />
        </div>
      </section>
      <section className="settings-card" aria-labelledby="settings-launch">
        <div className="settings-card__head">
          <h2 id="settings-launch">{t("启动偏好")}</h2>
        </div>
        <div className="settings-row" data-setting="launch-mode">
          <div className="settings-row__label">
            <span className="settings-row__name">{t("默认启动模式")}</span>
            <span className="settings-row__hint">
              {t("使用此游戏版本在官方配置中定义的启动参数。")}
            </span>
          </div>
          <div className="settings-row__control">
            <select
              className="ui-select"
              aria-label={t("默认启动模式")}
              value={settings.launchMode}
              disabled={isBusy}
              onChange={(event) => persist({ launchMode: event.target.value })}
            >
              <option value="normal">{t("标准模式")}</option>
              <option value="debug">{t("调试模式")}</option>
            </select>
          </div>
        </div>
        <div className="settings-row" data-setting="close-on-launch">
          <div className="settings-row__label">
            <span className="settings-row__name">
              {t("启动游戏后关闭启动器")}
            </span>
            <span className="settings-row__hint">
              {t("游戏进程创建成功后，自动关闭此窗口。")}
            </span>
          </div>
          <div className="settings-row__control">
            <Switch
              label={t("启动游戏后关闭启动器")}
              checked={Boolean(preferences.closeOnLaunch)}
              disabled={isBusy}
              onChange={(checked) => update({ closeOnLaunch: checked })}
            />
          </div>
        </div>
        <div className="settings-row" data-setting="tray-while-running">
          <div className="settings-row__label">
            <span className="settings-row__name">
              {t("游戏运行时缩到托盘")}
            </span>
            <span className="settings-row__hint">
              {t("游戏启动后隐藏窗口，只在托盘留一个图标。")}
            </span>
            {preferences.trayWhileRunning ? (
              <span className="settings-row__hint">
                {t("已关闭“启动游戏后关闭启动器”，两者只能选一个。")}
              </span>
            ) : null}
          </div>
          <div className="settings-row__control">
            <Switch
              label={t("游戏运行时缩到托盘")}
              checked={Boolean(preferences.trayWhileRunning)}
              disabled={isBusy}
              onChange={(checked) =>
                // Contract 13.4: hiding to the tray and closing on launch exclude each other.
                update({
                  trayWhileRunning: checked,
                  closeOnLaunch: checked ? false : preferences.closeOnLaunch,
                })
              }
            />
          </div>
        </div>
        <div className="settings-row" data-setting="restore-on-exit">
          <div className="settings-row__label">
            <span className="settings-row__name">
              {t("游戏退出后恢复窗口")}
            </span>
            <span className="settings-row__hint">
              {preferences.trayWhileRunning
                ? t("游戏退出时自动显示启动器。")
                : t("打开“游戏运行时缩到托盘”后可用。")}
            </span>
          </div>
          <div className="settings-row__control">
            <Switch
              label={t("游戏退出后恢复窗口")}
              checked={preferences.restoreOnGameExit !== false}
              disabled={isBusy || !preferences.trayWhileRunning}
              onChange={(checked) => update({ restoreOnGameExit: checked })}
            />
          </div>
        </div>
        <div className="settings-row" data-setting="rerun-onboarding">
          <div className="settings-row__label">
            <span className="settings-row__name">
              {t("重新运行首次启动引导", {})}
            </span>
            <span className="settings-row__hint">
              {t("按当前状态再走一遍三步引导，已有的播放集不会被覆盖。")}
            </span>
          </div>
          <div className="settings-row__control">
            <button
              type="button"
              className="ui-btn ui-btn--sm"
              disabled={isBusy}
              onClick={() => openPage("onboarding")}
            >
              {t("重新运行")}
            </button>
          </div>
        </div>
        <div className="settings-row" data-setting="mod-backup">
          <div className="settings-row__label">
            <span className="settings-row__name">{t("模组配置备份")}</span>
            <span className="settings-row__hint">
              {t("应用模组、DLC 和游戏设置前自动备份，启动失败时恢复。")}
            </span>
          </div>
          <div className="settings-row__control">
            <span className="settings-row__hint">{t("始终开启")}</span>
          </div>
        </div>
      </section>
      <section className="settings-card" aria-labelledby="settings-display">
        <div className="settings-card__head">
          <h2 id="settings-display">{t("显示")}</h2>
        </div>
        <div className="settings-row" data-setting="ui-scale">
          <div className="settings-row__label">
            <span className="settings-row__name">{t("界面缩放")}</span>
            <span className="settings-row__hint">
              {t(
                "在系统缩放之外单独调整，只影响 IRONCLAD。当前 {0}%，窗口最小尺寸随之变为 {1} × {2}。",
                {
                  0: uiScale,
                  1: Math.round(1000 * (uiScale / 100)),
                  2: Math.round(740 * (uiScale / 100)),
                },
              )}
            </span>
          </div>
          <div className="settings-row__control">
            <div
              className="ui-segmented"
              role="radiogroup"
              aria-label={t("界面缩放")}
            >
              {[90, 100, 110, 125].map((step) => {
                const fits =
                  !workArea ||
                  (Math.round(1000 * (step / 100)) <= workArea.width &&
                    Math.round(740 * (step / 100)) <= workArea.height);
                return (
                  <button
                    type="button"
                    key={step}
                    role="radio"
                    aria-checked={uiScale === step}
                    className="ui-segmented__item"
                    disabled={isBusy || !fits}
                    title={fits ? undefined : t("当前屏幕放不下这一档。")}
                    onClick={() => update({ uiScale: step })}
                  >
                    {step}%
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>
      <section
        className="settings-card"
        aria-labelledby="settings-notifications"
      >
        <div className="settings-card__head">
          <h2 id="settings-notifications">{t("通知")}</h2>
          <p className="settings-card__hint">
            {t(
              "启动器在后台时用系统通知提醒你。游戏运行时先不弹出，退出后再补发。",
            )}
          </p>
        </div>
        {NOTIFICATIONS.map(([key, name, hint]) => (
          <div key={key} className="settings-row" data-setting={key}>
            <div className="settings-row__label">
              <span className="settings-row__name">{t(name)}</span>
              <span className="settings-row__hint">{t(hint)}</span>
            </div>
            <div className="settings-row__control">
              <Switch
                label={t(name)}
                checked={preferences[key] !== false}
                disabled={isBusy}
                onChange={(checked) => update({ [key]: checked })}
              />
            </div>
          </div>
        ))}
      </section>
    </>
  );
}
