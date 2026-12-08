import React, { useEffect, useState } from "react";
import { FolderOpen } from "lucide-react";
import { api } from "../../app/env.js";
import { useI18n } from "../../i18n.jsx";

// 设置 › 存储 (pages/settings.md 3.4). The renderer never sends a path: it sends one of
// the fixed keys in contract 3.3 and the main process resolves it.
export default function StorageSettings({ app }) {
  return (
    <>
      <LocalPaths app={app} />
      <RepositoryLocations app={app} />
    </>
  );
}

function LocalPaths({ app }) {
  const { t, message } = useI18n();
  const { isBusy, perform, state } = app;
  const paths = state.paths || {};
  const rows = [
    ["userData", t("游戏用户目录 / 本地模组"), paths.userData],
    ["workshopContent", t("Steam 创意工坊模组"), paths.workshopContent],
    ["settings", t("启动器设置 / 播放集"), paths.settings],
  ];
  return (
    <section className="settings-card" aria-labelledby="settings-storage">
      <div className="settings-card__head">
        <h2 id="settings-storage">{t("本地资料")}</h2>
      </div>
      {rows.map(([key, label, value]) => (
        <div className="settings-row" key={key} data-setting={key}>
          <div className="settings-row__label">
            <span className="settings-row__name">{label}</span>
            <span className="settings-row__hint">
              <code title={value || ""} translate="no">
                {value || t("未找到 Steam 库")}
              </code>
            </span>
          </div>
          <div className="settings-row__control">
            {value ? (
              <button
                type="button"
                className="ui-btn ui-btn--sm"
                disabled={isBusy}
                onClick={() =>
                  perform(
                    "folder",
                    async () => {
                      await api.openSystemFolder(key);
                      return true;
                    },
                    null,
                  )
                }
              >
                <FolderOpen aria-hidden="true" size={14} />
                {t("打开")}
              </button>
            ) : null}
          </div>
        </div>
      ))}
      {message(state.warnings?.find((item) => /Steam/.test(item)))
        ? null
        : null}
    </section>
  );
}

function formatBytes(bytes, locale) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return (
    new Intl.NumberFormat(locale, {
      maximumFractionDigits: unit < 2 ? 0 : 1,
    }).format(value) +
    " " +
    units[unit]
  );
}

// 设置 › 存储 › 模组仓库与下载库 (docs/mod-repository.md 6.1, 5.3, 7). These two are
// folders the user picks with the system dialog, so they are not in contract 3.3's
// fixed list; the main process validates each choice.
function RepositoryLocations({ app }) {
  const { t, locale } = useI18n();
  const { isBusy, perform } = app;
  const [repository, setRepository] = useState(null);
  const [direct, setDirect] = useState(null);
  useEffect(() => {
    let alive = true;
    api
      .getModRepository?.()
      .then((value) => alive && setRepository(value))
      .catch(() => {});
    api
      .getDirectState?.()
      .then((value) => alive && setDirect(value))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  if (!api.getModRepository && !api.getDirectState) return null;
  async function changeRepository(task, success) {
    const result = await perform("mod-project", task, success);
    if (result) setRepository(result);
  }
  async function changeLibrary(task, success) {
    const result = await perform("direct", task, success);
    if (result) setDirect(result);
  }
  const library = direct?.library;
  const settings = direct?.settings;
  const count = library?.items?.length || 0;
  return (
    <section className="settings-card" aria-labelledby="settings-repository">
      <div className="settings-card__head">
        <h2 id="settings-repository">{t("模组仓库与下载库")}</h2>
      </div>
      <p className="settings-card__note">
        {t(
          "更改位置不会搬动已有的文件：已收入仓库的模组留在原来的文件夹；下载库原位置里的模组，切回原位置后会重新出现。",
        )}
      </p>
      {repository ? (
        <div className="settings-row" data-setting="modRepository">
          <div className="settings-row__label">
            <span className="settings-row__name">{t("模组仓库")}</span>
            <span className="settings-row__hint">
              {repository.root ? (
                <code title={repository.root} translate="no">
                  {repository.root}
                </code>
              ) : (
                t("还没有选择。想修改的模组收入仓库后，每个模组各占一个子文件夹。")
              )}
            </span>
            {repository.root && !repository.available ? (
              <span className="settings-row__hint" role="alert">
                {t("找不到这个文件夹。重新连接它所在的磁盘，或者另选位置。")}
              </span>
            ) : null}
          </div>
          <div className="settings-row__control">
            {repository.root && repository.available ? (
              <button
                type="button"
                className="ui-btn ui-btn--sm"
                disabled={isBusy}
                onClick={() =>
                  perform("mod-project", () => api.openModRepository(), null)
                }
              >
                <FolderOpen aria-hidden="true" size={14} />
                {t("打开")}
              </button>
            ) : null}
            <button
              type="button"
              className="ui-btn ui-btn--sm"
              disabled={isBusy}
              onClick={() =>
                changeRepository(
                  () => api.chooseModRepository(),
                  (value) =>
                    value &&
                    "模组仓库位置已更新。已有的模组留在原来的文件夹，之后收入的模组放到新位置。",
                )
              }
            >
              {repository.root ? t("更改位置") : t("选择位置")}
            </button>
            {repository.root ? (
              <button
                type="button"
                className="ui-btn ui-btn--sm"
                disabled={isBusy}
                onClick={() =>
                  changeRepository(
                    () => api.clearModRepository(),
                    "已不再使用这个仓库位置。已有的模组留在原来的文件夹。",
                  )
                }
              >
                {t("不再使用")}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      {settings ? (
        <div className="settings-row" data-setting="directLibrary">
          <div className="settings-row__label">
            <span className="settings-row__name">{t("启动器下载库")}</span>
            <span className="settings-row__hint">
              <code title={settings.libraryRoot} translate="no">
                {settings.libraryRoot}
              </code>
            </span>
            <span className="settings-row__hint">
              {t("{0} 个模组，共 {1}", {
                0: count,
                1: formatBytes(library?.bytes || 0, locale),
              })}
            </span>
          </div>
          <div className="settings-row__control">
            <button
              type="button"
              className="ui-btn ui-btn--sm"
              disabled={isBusy}
              onClick={() =>
                perform(
                  "direct",
                  async () => {
                    await api.openDirectLibrary(null);
                    return true;
                  },
                  null,
                )
              }
            >
              <FolderOpen aria-hidden="true" size={14} />
              {t("打开")}
            </button>
            <button
              type="button"
              className="ui-btn ui-btn--sm"
              disabled={isBusy || direct.busy}
              onClick={() =>
                changeLibrary(
                  () => api.chooseDirectLibrary(),
                  (value) => value && "下载库位置已更新",
                )
              }
            >
              {t("更改位置")}
            </button>
            {settings.customLibrary ? (
              <button
                type="button"
                className="ui-btn ui-btn--sm"
                disabled={isBusy || direct.busy}
                onClick={() =>
                  changeLibrary(
                    () => api.resetDirectLibrary(),
                    "下载库已恢复到默认位置",
                  )
                }
              >
                {t("恢复默认位置")}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
