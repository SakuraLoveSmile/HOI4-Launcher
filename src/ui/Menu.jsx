import React, { useEffect, useRef } from "react";
import { Check } from "lucide-react";
import { pushLayer } from "../app/shortcuts.js";
import "./ui.css";

// Dropdown menu (components.md 6). The caller positions the wrapper; the menu owns
// keyboard order, Enter activation, Esc closing and returning focus to the trigger.
export default function Menu({
  open,
  onClose,
  onSelect,
  items,
  label,
  className = "",
}) {
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const trigger = document.activeElement;
    const items = ref.current?.querySelectorAll(
      '[role="menuitem"]:not(:disabled)',
    );
    items?.[0]?.focus();
    function onKeyDown(event) {
      const focusable = Array.from(
        ref.current?.querySelectorAll('[role="menuitem"]:not(:disabled)') || [],
      );
      if (!focusable.length) return;
      const index = focusable.indexOf(document.activeElement);
      if (event.key === "ArrowDown") {
        event.preventDefault();
        focusable[(index + 1) % focusable.length].focus();
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        focusable[(index - 1 + focusable.length) % focusable.length].focus();
      } else if (event.key === "Home") {
        event.preventDefault();
        focusable[0].focus();
      } else if (event.key === "End") {
        event.preventDefault();
        focusable[focusable.length - 1].focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    const release = pushLayer(closeRef.current);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      release();
      if (trigger && typeof trigger.focus === "function") trigger.focus();
    };
  }, [open]);

  if (!open) return null;
  return (
    <div
      className={"ui-menu" + (className ? " " + className : "")}
      role="menu"
      aria-label={label}
      ref={ref}
      onMouseDown={(event) => event.stopPropagation()}
    >
      {items.map((item) =>
        item.divider ? (
          <hr key={item.id} className="ui-menu__divider" />
        ) : (
          <button
            key={item.id}
            type="button"
            role="menuitem"
            className={
              "ui-menu__item" +
              (item.danger ? " ui-menu__item--danger" : "") +
              (item.checked ? " ui-menu__item--checked" : "")
            }
            disabled={item.disabled}
            onClick={() => {
              onSelect(item.id);
              onClose();
            }}
          >
            {item.icon ? <item.icon aria-hidden="true" /> : null}
            {item.label}
            {item.checked ? <Check aria-hidden="true" /> : null}
          </button>
        ),
      )}
    </div>
  );
}
