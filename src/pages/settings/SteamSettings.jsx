import React, { useEffect, useState } from "react";
import { LogIn, LogOut, Plug, Unplug } from "lucide-react";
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
      <LauncherDownloadSettings app={app} />
    </>
  );
}

const PROXY_NOTES = {
  "socks-unsupported": "系统代理是 SOCKS 代理，启动器下载暂不支持，会直接连接。",
  "https-unsupported": "系统代理是 HTTPS 代理，启动器下载暂不支持，会直接连接。",
  invalid: "无法识别系统代理地址，启动器下载会直接连接。",
};
const CONCURRENCY = [2, 4, 6, 8, 12, 16];

// 设置 › Steam › 启动器下载 (docs/mod-repository.md 7): the account that downloads
// Workshop items without the Steam client, and how it reaches Steam. Signing in
// happens on 发现模组, where the QR code and the code prompts live.
function LauncherDownloadSettings({ app }) {
  const { t, message } = useI18n();
  const { isBusy, perform, openPage } = app;
  const [direct, setDirect] = useState(null);
  const [mode, setMode] = useState("system");
  const [proxyUrl, setProxyUrl] = useState("");
  function accept(value) {
    setDirect(value);
    setMode(value.settings.proxyMode);
    setProxyUrl(value.settings.proxyUrl || "");
  }
  useEffect(() => {
    let alive = true;
    api
      .getDirectState?.()
      .then((value) => alive && accept(value))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  if (!api.getDirectState || !direct) return null;
  const account = direct.account;
  const settings = direct.settings;
  const downloading = Boolean(direct.busy);
  async function save(input) {
    const result = await perform(
      "direct",
      () => api.setDirectSettings(input),
      "启动器下载设置已保存",
    );
    if (result) accept(result);
    else setMode(direct.settings.proxyMode);
  }
  async function logout() {
    const result = await perform("direct", () => api.logoutDirect(), "已退出登录");
    if (result) accept(result);
  }
  function changeMode(value) {
    setMode(value);
    // A manual proxy needs its address first; the other two apply at once.
    if (value !== "manual") save({ proxyMode: value });
  }
  const status = !account
    ? t("未登录")
    : account.expired
      ? t("登录已过期")
      : t("已登录 Steam 账号：{0}", { 0: account.accountName });
  return (
    <section className="settings-card" aria-labelledby="settings-direct">
      <div className="settings-card__head">
        <h2 id="settings-direct">{t("启动器下载")}</h2>
        <span
          className={
            account && !account.expired
              ? "ui-pill ui-pill--ok"
              : "ui-pill ui-pill--dim"
          }
        >
          {account && !account.expired ? t("已登录") : t("未登录")}
        </span>
      </div>
      <p className="settings-card__note">
        {t(
          "用你自己的 Steam 账号直接从 Steam 服务器下载创意工坊模组，不需要 Steam 客户端。登录在“发现模组”页面进行。",
        )}
      </p>
      <div className="settings-row" data-setting="direct-account">
        <div className="settings-row__label">
          <span className="settings-row__name">{status}</span>
          {account && !account.persistent ? (
            <span className="settings-row__hint">
              {t("系统不支持加密保存，这次登录只在启动器本次运行期间有效。")}
            </span>
          ) : null}
        </div>
        <div className="settings-row__control">
          {account ? (
            <button
              type="button"
              className="ui-btn ui-btn--sm"
              disabled={isBusy || downloading}
              onClick={logout}
            >
              <LogOut aria-hidden="true" size={14} />
              {t("退出登录")}
            </button>
          ) : null}
          {!account || account.expired ? (
            <button
              type="button"
              className="ui-btn ui-btn--sm ui-btn--gold-outline"
              onClick={() => openPage("discover")}
            >
              <LogIn aria-hidden="true" size={14} />
              {t("去登录")}
            </button>
          ) : null}
        </div>
      </div>
      <div className="settings-row" data-setting="direct-proxy">
        <div className="settings-row__label">
          <span className="settings-row__name">{t("网络")}</span>
          <span className="settings-row__hint">
            {settings.proxyMode === "system" && PROXY_NOTES[settings.proxyNote]
              ? t(PROXY_NOTES[settings.proxyNote])
              : t("登录和下载都走这里。改动从下一次连接 Steam 开始生效。")}
          </span>
        </div>
        <div className="settings-row__control">
          <select
            className="ui-select"
            aria-label={t("网络")}
            value={mode}
            disabled={isBusy}
            onChange={(event) => changeMode(event.target.value)}
          >
            <option value="system">{t("跟随系统代理")}</option>
            <option value="direct">{t("不使用代理")}</option>
            <option value="manual">{t("手动设置代理")}</option>
          </select>
        </div>
      </div>
      {mode === "manual" ? (
        <form
          className="settings-row"
          data-setting="direct-proxy-url"
          onSubmit={(event) => {
            event.preventDefault();
            save({ proxyMode: "manual", proxyUrl });
          }}
        >
          <div className="settings-row__label">
            <span className="settings-row__name">{t("代理地址")}</span>
            <span className="settings-row__hint">
              {t("只支持 HTTP 代理，例如 http://127.0.0.1:7890。")}
            </span>
          </div>
          <div className="settings-row__control">
            <input
              className="ui-field"
              aria-label={t("代理地址")}
              value={proxyUrl}
              placeholder="http://127.0.0.1:7890"
              spellCheck="false"
              maxLength={256}
              disabled={isBusy}
              onChange={(event) => setProxyUrl(event.target.value)}
            />
            <button
              type="submit"
              className="ui-btn ui-btn--sm"
              disabled={isBusy || !proxyUrl.trim()}
            >
              {t("保存")}
            </button>
          </div>
        </form>
      ) : null}
      <div className="settings-row" data-setting="direct-concurrency">
        <div className="settings-row__label">
          <span className="settings-row__name">{t("同时下载的分块数")}</span>
          <span className="settings-row__hint">
            {t("网络不稳定或经常超时时调低。")}
          </span>
        </div>
        <div className="settings-row__control">
          <select
            className="ui-select"
            aria-label={t("同时下载的分块数")}
            value={settings.concurrency}
            disabled={isBusy}
            onChange={(event) =>
              save({ concurrency: Number(event.target.value) })
            }
          >
            {[...new Set([...CONCURRENCY, settings.concurrency])]
              .sort((a, b) => a - b)
              .map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
          </select>
        </div>
      </div>
      {message(direct.library?.error) ? (
        <p className="settings-card__note" role="alert">
          {message(direct.library.error)}
        </p>
      ) : null}
    </section>
  );
}
