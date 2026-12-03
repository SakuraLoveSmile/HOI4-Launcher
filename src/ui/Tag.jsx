import React from "react";
import "./ui.css";

// Inline tag (components.md 2.2): only problems and "new" carry one.
export default function Tag({ tone = "neutral", icon: Icon, children }) {
  return (
    <span className={"ui-tag ui-tag--" + tone}>
      {Icon ? <Icon aria-hidden="true" /> : null}
      {children}
    </span>
  );
}
