import React from "react";
import Dialog from "../../ui/Dialog.jsx";
import SteamWorkshop from "../../SteamWorkshop.jsx";
import { api } from "../../app/env.js";
import "./discover.css";

// 发现模组 (docs/ui-refactor/pages/discover.md): Steam Workshop only. The Paradox
// catalogue is no longer rendered anywhere (contract 16.1); its files were removed in P5.
export default function DiscoverPage({ app }) {
  return (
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
  );
}
