import React, { useEffect } from "react";
import { X } from "lucide-react";
import { pushLayer } from "../app/shortcuts.js";
import "./ui.css";

// Right-hand drawer (components.md 7). modal drawers dim the rest and treat a click
// on the scrim as a cancel; tool drawers leave the page usable.
export default function Drawer({
  open,
  onClose,
  title,
  subtitle,
  children,
  foot,
  modal = false,
  label,
}) {
  useEffect(() => {
    if (!open) return;
    return pushLayer(onClose);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <>
      {modal ? (
        <div
          className="ui-drawer__scrim"
          onMouseDown={onClose}
          aria-hidden="true"
        />
      ) : null}
      <aside
        className={"ui-drawer" + (modal ? " ui-drawer--modal" : "")}
        role="dialog"
        aria-modal={modal}
        aria-label={label || title}
      >
        <div className="ui-drawer__head">
          <div>
            <div className="ui-drawer__title">{title}</div>
            {subtitle ? (
              <div className="ui-drawer__subtitle">{subtitle}</div>
            ) : null}
          </div>
          <button
            type="button"
            className="ui-btn ui-btn--icon"
            aria-label={label || title}
            onClick={onClose}
          >
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="ui-drawer__body">{children}</div>
        {foot ? <div className="ui-drawer__foot">{foot}</div> : null}
      </aside>
    </>
  );
}
