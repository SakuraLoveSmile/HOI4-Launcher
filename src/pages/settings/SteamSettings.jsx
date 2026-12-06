import React, { useEffect, useState } from "react";
import { Plug, Unplug } from "lucide-react";
import { api } from "../../app/env.js";
import { useI18n } from "../../i18n.jsx";
import Switch from "../../ui/Switch.jsx";

// 设置 › Steam (pages/settings.md 3.3): the client connection only. The Workshop
// preferences that belong to onboarding (想法 13) arrive with P4g, together with the
// preference fields they need in the settings schema.
export default function SteamSettings({ app }) {
  const { t, message } = useI18n();
  const { isBusy, perform, settings } = app;
  const preferences = settings?.launcherPreferences || {};
  const [steam, setSteam] = useState({ connected: false, account: null });
  useEffect(() => {
    let alive = true;
    api
      .getSteamState?.()
      .then((result) => alive && setSteam(result))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const connected = Boolean(steam.connected);
  async function toggle() {
    const result = await perform(
      "steam",
      () => (connected ? api.disconnectSteam() : api.connectSteam()),
      connected ? "已断开 Steam" : "已连接 Steam",
    );
    if (result) setSteam(result);
  }
  return (
    <>
      <section className="settings-card" aria-labelledby="settings-steam">
        <div className="settings-card__head">
          <h2 id="settings-steam">{t("Steam 客户端")}</h2>
          <span
            className={
              connected ? "ui-pill ui-pill--ok" : "ui-pill ui-pill--dim"
            }
          >
            {connected ? t("已连接") : t("未连接")}
          </span>
        </div>
        <p className="settings-card__note">
          {t(
            "连接正在运行的 Steam 客户端后，可以浏览、订阅和更新创意工坊模组。",
          )}
        </p>
        <div className="settings-row" data-setting="steam-client">
          <div className="settings-row__label">
            <span className="settings-row__name">
              {connected
                ? t("已连接 Steam · {0}", {
                    0:
                      typeof steam.account === "string"
                        ? steam.account
                        : steam.account?.name || "",
                  })
                : t("未连接 Steam")}
            </span>
          </div>
          <div className="settings-row__control">
            {connected ? (
              <button
                type="button"
                className="ui-btn ui-btn--sm"
                disabled={isBusy}
                onClick={toggle}
              >
                <Unplug aria-hidden="true" size={14} />
                {t("断开连接")}
              </button>
            ) : (
              <button
                type="button"
                className="ui-btn ui-btn--sm ui-btn--gold-outline"
                disabled={isBusy}
                onClick={toggle}
              >
                <Plug aria-hidden="true" size={14} />
                {t("连接 Steam")}
              </button>
            )}
          </div>
        </div>
        {message(steam.error) ? (
          <p className="settings-card__note" role="alert">
            {message(steam.error)}
          </p>
        ) : null}
      </section>
      <section className="settings-card" aria-labelledby="settings-workshop">
        <div className="settings-card__head">
          <h2 id="settings-workshop">{t("创意工坊")}</h2>
        </div>
        {[
          [
            "checkWorkshopBeforeLaunch",
            "启动游戏前检查创意工坊更新",
            "有更新没下载完时，启动区会提示等待。",
            true,
          ],
          [
            "autoAddSubscribed",
            "新订阅的模组自动加入当前播放集",
            "关闭时只放进模组库，由你决定加到哪个播放集。",
            false,
          ],
        ].map(([key, name, hint, fallback]) => (
          <div key={key} className="settings-row" data-setting={key}>
            <div className="settings-row__label">
              <span className="settings-row__name">{t(name)}</span>
              <span className="settings-row__hint">{t(hint)}</span>
            </div>
            <div className="settings-row__control">
              <Switch
                label={t(name)}
                checked={preferences[key] ?? fallback}
                disabled={isBusy}
                onChange={(checked) =>
                  app.persist({
                    launcherPreferences: { ...preferences, [key]: checked },
                  })
                }
              />
            </div>
          </div>
        ))}
      </section>
    </>
  );
}
