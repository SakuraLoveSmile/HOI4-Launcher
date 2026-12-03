import React from "react";
import "./ui.css";

// Switch (components.md 3): a button with role="switch"; the label is required so a
// screen reader hears what it turns on or off.
export default function Switch({ checked, onChange, label, disabled = false }) {
  return (
    <button
      type="button"
      role="switch"
      className="ui-switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    />
  );
}
