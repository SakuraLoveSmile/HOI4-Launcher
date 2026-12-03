import { useEffect, useState } from "react";
import GamePerformance from "../../GamePerformance.jsx";
import { api, isPreview } from "../../app/env.js";

export default function PerformancePage({ app }) {
  const { busy, isBusy, perform } = app;
  // Contract 7.5: the session list names the campaign a session belongs to. The
  // mapping comes from the launch records (session id -> campaign), not from the
  // performance service, so statistics never need to know about campaigns.
  const [campaigns, setCampaigns] = useState({});

  useEffect(() => {
    let alive = true;
    Promise.all([
      api.getCampaigns?.().catch(() => null),
      api.getLaunchRecords?.({ limit: 200 }).catch(() => []),
    ]).then(([listed, records]) => {
      if (!alive) return;
      const names = new Map(
        (listed?.campaigns || []).map((item) => [item.id, item.name]),
      );
      const bySession = {};
      for (const record of records || []) {
        if (!record.performanceSessionId || !record.campaignId) continue;
        const name = names.get(record.campaignId);
        if (name) bySession[record.performanceSessionId] = name;
      }
      setCampaigns(bySession);
    });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <GamePerformance
      api={api}
      perform={perform}
      busy={isBusy}
      preview={isPreview}
      campaignOf={(id) => campaigns[id] || null}
    />
  );
}
