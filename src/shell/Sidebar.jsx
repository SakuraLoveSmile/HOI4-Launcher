import React from "react";
import { useI18n } from "../i18n.jsx";
import { navGroups } from "../app/nav-items.js";
import LaunchDock from "./LaunchDock.jsx";
import "./shell.css";

// Left rail (docs/ui-refactor/shell.md 2): brand, grouped navigation, flexible space,
// and the launch dock pinned at the bottom so every page can start the game.
export default function Sidebar({ app }) {
  const { t } = useI18n();
  const { mods, page, openPage } = app;
  return (
    <aside className="shell-sidebar">
      <div className="shell-brand">
        <span className="shell-brand__bars" aria-hidden="true">
          <span className="shell-brand__bar" />
          <span className="shell-brand__bar" />
          <span className="shell-brand__bar" />
        </span>
        <span className="shell-brand__name" translate="no">
          IRONCLAD
        </span>
      </div>
      <nav className="shell-nav" aria-label={t("主导航")}>
        {navGroups.map((group, index) => (
          <React.Fragment key={index}>
            {index > 0 ? <hr className="shell-nav__divider" /> : null}
            {group.map((item) => (
              <button
                key={item.id}
                type="button"
                className="shell-nav__item"
                aria-current={page === item.id ? "page" : undefined}
                onClick={() => openPage(item.id)}
              >
                <item.icon aria-hidden="true" />
                {t(item.label)}
                {item.count === "mods" ? (
                  <span className="shell-nav__count">{mods.length}</span>
                ) : null}
              </button>
            ))}
          </React.Fragment>
        ))}
      </nav>
      <div className="shell-sidebar__spacer" />
      <LaunchDock app={app} />
    </aside>
  );
}
