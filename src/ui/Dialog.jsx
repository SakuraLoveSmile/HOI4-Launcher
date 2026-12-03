import React, { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";
import { useI18n } from "../i18n.jsx";
import { pushLayer } from "../app/shortcuts.js";
import "./ui.css";

// Modal dialog (components.md 7). Kept source-compatible with the pre-refactor
// component ({ title, children, onClose }) so the pages that still use it work
// unchanged; `footer` and `busy` are new.
export default function Dialog({
  title,
  children,
  onClose,
  footer,
  busy = false,
}) {
  const { t } = useI18n();
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  const busyRef = useRef(busy);
  closeRef.current = onClose;
  busyRef.current = busy;
  const titleId = useId();

  useEffect(() => {
    const previous = document.activeElement;
    (
      ref.current?.querySelector("input, textarea") ||
      ref.current?.querySelector("button")
    )?.focus();
    function handleKey(event) {
      if (event.key !== "Tab") return;
      const items = [
        ...ref.current.querySelectorAll(
          "button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)",
        ),
      ];
      if (!items.length) return;
      const first = items[0];
      const last = items.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      }
      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", handleKey);
    const release = pushLayer(() => {
      if (!busyRef.current) closeRef.current();
    });
    return () => {
      document.removeEventListener("keydown", handleKey);
      release();
      previous?.focus();
    };
  }, []);

  return (
    <div
      className="ui-dialog__scrim"
      onMouseDown={(event) =>
        event.target === event.currentTarget && !busy && onClose()
      }
    >
      <section
        className="ui-dialog"
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="ui-dialog__head">
          <h2 className="ui-dialog__title" id={titleId}>
            {title}
          </h2>
          <button
            type="button"
            className="ui-btn ui-btn--icon"
            aria-label={t("关闭对话框")}
            onClick={onClose}
          >
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="ui-dialog__body">{children}</div>
        {footer ? <div className="ui-dialog__foot">{footer}</div> : null}
      </section>
    </div>
  );
}
