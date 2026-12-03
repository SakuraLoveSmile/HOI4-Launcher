import React from "react";
import { LoaderCircle } from "lucide-react";
import "./ui.css";

// One button for the whole app (components.md 1). The variant picks the look; the
// busy variant replaces the label with a spinner and keeps the width stable so a
// row of buttons does not jump while something saves.
export default function Button({
  variant = "secondary",
  icon: Icon,
  busy = false,
  busyLabel,
  className = "",
  children,
  ...rest
}) {
  const classes =
    "ui-btn ui-btn--" + variant + (className ? " " + className : "");
  return (
    <button
      type="button"
      className={classes}
      disabled={busy || rest.disabled}
      {...rest}
    >
      {busy && busyLabel ? (
        <LoaderCircle className="ui-btn__busy" aria-hidden="true" />
      ) : Icon ? (
        <Icon aria-hidden="true" />
      ) : null}
      {busy && busyLabel ? busyLabel : children}
    </button>
  );
}
