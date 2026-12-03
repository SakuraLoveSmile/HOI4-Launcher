import React, { useEffect, useRef } from "react";
import { LoaderCircle, RefreshCw, TriangleAlert } from "lucide-react";
import { useI18n } from "../i18n.jsx";
import AppOverlays from "../app/overlays.jsx";
import Sidebar from "./Sidebar.jsx";
import CommandPalette from "../ui/CommandPalette.jsx";
import DropImport from "../ui/DropImport.jsx";
import Titlebar from "./Titlebar.jsx";
import "./shell.css";

// Window frame (docs/ui-refactor/shell.md): 36px title bar, 224px sidebar with the
// launch dock, and the page area. Page bodies are still the pre-refactor markup, so
// this file only owns the frame, the page heading row and the non-blocking banner.
export default function AppShell({ app, actions, children }) {
  const { t } = useI18n();
  const { busy, isBusy, loadError, message, page, pageTitle, refresh, state } =
    app;
  const bannerWarnings = (state?.warnings || []).filter(
    (warning) => warning !== state?.launchBlockedReason,
  );
  const flush = page === "mods" || page === "onboarding";
  // The onboarding wizard is a whole-window page: title bar only, no sidebar or dock
  // (features/onboarding.md 1).
  const bare = page === "onboarding";
  // Page switches start at the top (0.30 behaviour kept): the scroll container is the
  // main column now, not the window.
  const mainRef = useRef(null);
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [page]);

  return (
    <div className="shell">
      <Titlebar app={app} />
      <div className="shell-body">
        {/* The triage page belongs to the mod library in the sidebar (crash-triage.md 1). */}
        {bare ? null : (
          <Sidebar
            app={{ ...app, page: app.page === "triage" ? "mods" : app.page }}
          />
        )}
        <DropImport app={app} />
        <CommandPalette
          app={app}
          open={Boolean(app.paletteOpen)}
          onOpen={app.openPalette}
          onClose={app.closePalette}
        />
        <main
          className={"shell-main" + (flush ? " shell-main--flush" : "")}
          ref={mainRef}
        >
          <div className="shell-main__inner">
            {bare ? null : (
            <div className="shell-page-head">
              <h1>{t(pageTitle)}</h1>
              {actions ? (
                <div className="shell-page-head__actions">{actions}</div>
              ) : null}
              <button
                type="button"
                className="ui-btn refresh-button"
                disabled={isBusy}
                onClick={() => refresh()}
              >
                <RefreshCw
                  className={busy === "refresh" ? "ui-btn__busy" : ""}
                  aria-hidden="true"
                />
                {t("刷新资料")}
              </button>
            </div>
            )}
            {!state ? (
              <div className="shell-boot">
                {message(loadError) ? (
                  <>
                    <TriangleAlert aria-hidden="true" />
                    <span>{message(loadError)}</span>
                    <button
                      type="button"
                      className="ui-btn"
                      disabled={isBusy}
                      onClick={() => refresh()}
                    >
                      {t("重新读取")}
                    </button>
                  </>
                ) : (
                  <>
                    <LoaderCircle className="ui-btn__busy" aria-hidden="true" />
                    <span>{t("正在读取本地游戏与模组…")}</span>
                  </>
                )}
              </div>
            ) : (
              <>
                {bannerWarnings.length ? (
                  <div className="ui-callout ui-callout--warn">
                    <TriangleAlert aria-hidden="true" />
                    <div className="ui-callout__body">
                      {bannerWarnings.map((warning) => (
                        <div key={warning}>{message(warning)}</div>
                      ))}
                    </div>
                  </div>
                ) : null}
                {children}
              </>
            )}
          </div>
        </main>
      </div>
      <AppOverlays app={app} />
    </div>
  );
}
