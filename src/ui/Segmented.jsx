import React from "react";
import "./ui.css";

// Segmented control (components.md 3): buttons with aria-pressed, one selection.
export default function Segmented({ options, value, onChange, label }) {
  return (
    <div className="ui-segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          className="ui-segmented__item"
          aria-pressed={option.id === value}
          onClick={() => onChange(option.id)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
