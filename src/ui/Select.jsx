import React from "react";
import "./ui.css";

// Native select (components.md 3): 32px high, field colours.
export default function Select({ options, value, onChange, label, disabled }) {
  return (
    <select
      className="ui-select"
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    >
      {options.map((option) => (
        <option
          key={option.value}
          value={option.value}
          disabled={option.disabled}
        >
          {option.label}
        </option>
      ))}
    </select>
  );
}
