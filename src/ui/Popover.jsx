import React from "react";
import { X } from "lucide-react";
import "./ui.css";

// Floating panel (components.md 6): title, subtitle, scrolling body, footer.
export default function Popover({
  open,
  onClose,
  title,
  subtitle,
  children,
  foot,
  label,
  className = "",
}) {
  if (!open) return null;
  return (
    <div
      className={"ui-popover" + (className ? " " + className : "")}
      role="dialog"
      aria-label={label || title}
    >
      <div className="ui-popover__head">
        <div>
          <div className="ui-popover__title">{title}</div>
          {subtitle ? (
            <div className="ui-popover__subtitle">{subtitle}</div>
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
      <div className="ui-popover__body">{children}</div>
      {foot ? <div className="ui-popover__foot">{foot}</div> : null}
    </div>
  );
}
