import React from "react";
import { Maximize2, Minus, X } from "lucide-react";
import { api, isPreview } from "../app/env.js";
import { useI18n } from "../i18n.jsx";
import "./shell.css";

// 36px title bar (docs/ui-refactor/shell.md 1). The command palette entry arrives
// with idea 7 (P4d); until then the bar is brand, preview badge and window buttons.
export default function Titlebar({ app }) {
  const { t } = useI18n();
  return (
    <header className="shell-titlebar">
      <span className="shell-titlebar__mark" translate="no">
        IC
      </span>
      <span className="shell-titlebar__name" translate="no">
        IRONCLAD
      </span>
      <button
        type="button"
        className="shell-titlebar__search"
        onClick={() => app?.openPalette?.()}
      >
        <span>{t("搜索或执行命令")}</span>
        <kbd translate="no">Ctrl</kbd>
        <kbd translate="no">K</kbd>
      </button>
      <span className="shell-titlebar__spacer" />
      {isPreview ? (
        <span className="shell-titlebar__badge">
          <span translate="no">{t("界面预览 · 示例数据")}</span>
        </span>
      ) : null}
      <div className="shell-titlebar__controls">
        {isPreview ? null : (
          <>
            <button
              type="button"
              className="shell-titlebar__control"
              aria-label={t("最小化")}
              onClick={() => api.minimize()}
            >
              <Minus aria-hidden="true" size={14} />
            </button>
            <button
              type="button"
              className="shell-titlebar__control"
              aria-label={t("最大化或还原")}
              onClick={() => api.maximize()}
            >
              <Maximize2 aria-hidden="true" size={12} />
            </button>
            <button
              type="button"
              className="shell-titlebar__control shell-titlebar__control--close"
              aria-label={t("关闭启动器")}
              onClick={() => api.close()}
            >
              <X aria-hidden="true" size={14} />
            </button>
          </>
        )}
      </div>
    </header>
  );
}
