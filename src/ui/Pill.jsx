import React from "react";
import "./ui.css";

// Status pill (components.md 2.1). Tone is one of ok, warn, bad, dim.
export default function Pill({ tone = "dim", icon: Icon, children }) {
  return (
    <span className={"ui-pill ui-pill--" + tone}>
      {Icon ? <Icon aria-hidden="true" /> : null}
      {children}
    </span>
  );
}
