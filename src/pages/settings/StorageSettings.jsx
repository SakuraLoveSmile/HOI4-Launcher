import React from "react";
import { FolderOpen } from "lucide-react";
import { api } from "../../app/env.js";
import { useI18n } from "../../i18n.jsx";

// 设置 › 存储 (pages/settings.md 3.4). The renderer never sends a path: it sends one of
// the fixed keys in contract 3.3 and the main process resolves it.
export default function StorageSettings({ app }) {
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
