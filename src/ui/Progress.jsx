import React from "react";
import "./ui.css";

export default function Progress({ value, label }) {
  const percent = Math.max(0, Math.min(100, Math.round((value || 0) * 100)));
  return (
    <div className="ui-progress">
      {label ? <span className="ui-progress__label nums">{label}</span> : null}
      <div
        className="ui-progress__track"
        role="progressbar"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className="ui-progress__fill" style={{ width: percent + "%" }} />
      </div>
    </div>
  );
}
