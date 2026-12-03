import React from "react";
import { createRoot } from "react-dom/client";
import App from "./app/App.jsx";
import { I18nProvider } from "./i18n.jsx";
import { ErrorBoundary } from "./ErrorBoundary.jsx";
import { clearCrashCount } from "./render-crash.mjs";
import "./styles/tokens.css";
import "./styles/base.css";
import "./pages/pages.css";
import "./styles/legacy-01.css";
import "./styles/legacy-02.css";
import "./styles/legacy-03.css";
import "./styles/legacy-04.css";
import "./styles/legacy-05.css";

// The boundary renders inside I18nProvider but carries its own plain text: calling
// t() there could crash a second time if the provider itself is what failed.
//
// The reload counter lives in sessionStorage, so a one-off glitch recovers quietly
// while a persistent one escalates instead of looping. It is cleared only after the
// window has stayed up for 20 s — see ErrorBoundary.
createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <I18nProvider>
      <ErrorBoundary
        onReload={() => window.location.reload()}
        onStable={() => clearCrashCount(window.sessionStorage)}
        onError={(error) => {
          // A renderer exception used to reach no record anywhere — the user saw a
          // sentence and could copy it, but nothing was written down (round 34).
          // The detail is bounded by the main process; the boundary itself stays
          // free of bridge assumptions in case the bridge is what broke.
          try {
            window.launcher?.reportRendererError?.(
              String(error?.stack || error?.message || error).slice(0, 500),
            );
          } catch {
            /* Reporting must never break the fallback. */
          }
        }}
        onCopy={(text) => {
          // No bridge here: the app may be exactly what is broken. The browser
          // clipboard API works without the preload script.
          navigator.clipboard?.writeText(text).catch(() => {});
        }}
      >
        <App />
      </ErrorBoundary>
    </I18nProvider>
  </React.StrictMode>,
);
