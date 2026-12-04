import React, { useEffect, useRef } from "react";
import Dialog from "../../ui/Dialog.jsx";
import SteamWorkshop from "../../SteamWorkshop.jsx";
import { api } from "../../app/env.js";
import "./discover.css";

// 发现模组 (docs/ui-refactor/pages/discover.md): Steam Workshop only. The Paradox
// catalogue is no longer rendered anywhere (contract 16.1).
export default function DiscoverPage({ app }) {
  // Contract 13.1: the jump list's "检查创意工坊更新" navigates here with
  // refreshSteam. Re-read the Steam state once per request, then drop the flag so
  // a later plain visit does not refresh again.
  const consumed = useRef(false);
  useEffect(() => {
    if (!app.pageParams?.refreshSteam) {
      consumed.current = false;
      return;
    }
    if (consumed.current) return;
    consumed.current = true;
    Promise.resolve(app.refreshSteam?.()).finally(() =>
      app.clearPageParams?.(),
    );
  }, [app.pageParams, app.refreshSteam, app.clearPageParams]);

  return (
    <SteamWorkshop
      api={api}
      state={app.state}
      perform={app.perform}
      busy={app.isBusy}
      Dialog={Dialog}
      onState={app.setState}
      setPageActions={app.setPageActions}
    />
  );
}
