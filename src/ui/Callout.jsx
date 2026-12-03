import React from "react";
import "./ui.css";

// Callout (components.md 5): one line of explanation with an optional action.
export default function Callout({
  tone = "warn",
  icon: Icon,
  children,
  actions,
}) {
  return (
    <div className={"ui-callout ui-callout--" + tone}>
      {Icon ? <Icon aria-hidden="true" /> : null}
      <div className="ui-callout__body">{children}</div>
      {actions}
    </div>
  );
}
