import React from "react";
import { Undo2, X } from "lucide-react";
import { useI18n } from "../i18n.jsx";
import "./ui.css";

// Undo toasts (components.md 8). The undo model lands with idea 4 (P4a); the
// container already renders whatever the caller hands it.
export default function UndoToasts({
  toasts = [],
  onUndo,
  onDismiss,
  drawerOpen = false,
}) {
  const { t } = useI18n();
  if (!toasts.length) return null;
  return (
    <div
      className={"ui-undo" + (drawerOpen ? " ui-undo--drawer-open" : "")}
      aria-live="polite"
    >
      {toasts.map((toast) => (
        <div key={toast.id} className="ui-undo__item" role="status">
          <span className="ui-undo__text" title={toast.text}>
            {toast.text}
          </span>
          {toast.actionLabel ? (
            <button
              type="button"
              className="ui-btn ui-btn--link"
              onClick={toast.onAction}
            >
              {toast.actionLabel}
            </button>
          ) : null}
          <button
            type="button"
            className="ui-btn ui-btn--link"
            onClick={() => onUndo(toast.id)}
          >
            <Undo2 aria-hidden="true" />
            {t("撤销")}
          </button>
          <button
            type="button"
            className="ui-btn ui-btn--icon-sm"
            aria-label={t("关闭提示")}
            onClick={() => onDismiss(toast.id)}
          >
            <X aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}
