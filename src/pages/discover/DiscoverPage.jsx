import React from "react";
import Dialog from "../../ui/Dialog.jsx";
import SteamWorkshop from "../../SteamWorkshop.jsx";
import LauncherDownloads from "../../LauncherDownloads.jsx";
import { api } from "../../app/env.js";
import "./discover.css";

// 发现模组 (docs/ui-refactor/pages/discover.md): Steam Workshop only. The Paradox
// catalogue is no longer rendered anywhere (contract 16.1); its files were removed in P5.
// The launcher download panel (docs/mod-repository.md 7) sits above the browser: it
// works without the Steam client the browser needs.
export default function DiscoverPage({ app }) {
  return (
    <>
      <LauncherDownloads
        api={api}
        perform={app.perform}
        busy={app.isBusy}
        state={app.state}
        onState={app.setState}
      />
      <SteamWorkshop
      api={api}
      state={app.state}
      perform={app.perform}
      busy={app.isBusy}
      Dialog={Dialog}
      onState={app.setState}
      setPageActions={app.setPageActions}
      pageParams={app.pageParams}
      />
    </>
  );
}
