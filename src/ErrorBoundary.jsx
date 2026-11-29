import React from "react";
import {
  bumpCrashCount,
  crashStage,
  CRASH_COPY_LABEL,
  CRASH_TEXT,
} from "./render-crash.mjs";

// A renderer exception used to leave the whole window blank: React unmounts the
// tree on an uncaught error, `#root` ends up empty, and the launcher looks frozen
// rather than broken. Measured in round 26 by opening 设置 with an incomplete
// bridge stub (`t.getAccount is not a function`): body text length went to 0.
//
// Round 27 then showed the boundary alone is not enough: a *persistent* exception
// (a data shape that is always wrong) crashed identically on every reload, so the
// single escape it offered — 重新载入界面 — was a loop. The count survives a reload
// (sessionStorage) but not a restart, so a one-off glitch still recovers quietly
// while a real dead end escalates.
//
// The text lives in render-crash.mjs on purpose: it must not depend on the i18n
// provider, which may be exactly what failed.
export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null, count: 0 };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error) {
    // Keep the raw error, but do not let a broken component take the window with it.
    const count = bumpCrashCount(this.storage());
    this.setState({ count });
    // A crash cancels the stable timer: it was not a healthy run after all.
    clearTimeout(this.stableTimer);
    this.props.onError?.(error);
  }

  componentDidMount() {
    // The count must NOT be cleared on mount: after a reload the boundary mounts
    // before the child throws, so clearing here would reset every retry and the
    // escalation would never happen. Only a window that stayed up for a while is
    // treated as recovered.
    if (this.state.error) return;
    this.stableTimer = setTimeout(() => this.props.onStable?.(), 20000);
  }

  componentWillUnmount() {
    clearTimeout(this.stableTimer);
  }

  storage() {
    try {
      return this.props.storage ?? globalThis.sessionStorage;
    } catch {
      return null;
    }
  }

  render() {
    if (!this.state.error) return this.props.children;
    const text = CRASH_TEXT[crashStage(this.state.count)];
    const message =
      (this.state.error &&
        (this.state.error.message || String(this.state.error))) ||
      "";
    return (
      <div className="render-crash" role="alert">
        <h1>{text.title}</h1>
        <p>{text.description}</p>
        {message && <pre>{message}</pre>}
        <div className="render-crash-actions">
          <button
            type="button"
            className="button primary"
            onClick={() => {
              this.setState({ error: null });
              this.props.onReload?.();
            }}
          >
            {text.action}
          </button>
          {message && (
            <button
              type="button"
              className="button subtle"
              onClick={() => {
                this.props.onCopy?.(message);
              }}
            >
              {CRASH_COPY_LABEL}
            </button>
          )}
        </div>
      </div>
    );
  }
}
