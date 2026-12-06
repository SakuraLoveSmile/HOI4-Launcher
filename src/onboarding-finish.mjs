// "Start using IRONCLAD" writes (roadmap-3 contract 15.3 / features/onboarding.md
// 3.3): import the chosen official playsets first, then bind the recent saves with
// the imported configuration as their baseline. Saving the completion marker and
// navigating stay in the page. Kept pure so the order and partial-failure behaviour
// are testable without Electron.

export function campaignName(filename) {
  return String(filename || "").replace(/\.hoi4$/i, "");
}

export async function importAndBindOnboarding({
  api,
  playsetIds = [],
  saves = [],
  bindSaves = true,
}) {
  let imported = null;
  if (Array.isArray(playsetIds) && playsetIds.length)
    imported = await api.importOfficialPlaysets(playsetIds);

  const bound = [];
  if (bindSaves && Array.isArray(saves) && saves.length) {
    // Re-running the wizard must not fail on saves that already have a campaign;
    // the direct binding rejects duplicates by design.
    const existing = new Set();
    try {
      const data = await api.getCampaigns?.();
      for (const item of data?.campaigns || [])
        existing.add(String(item.filename || "").toLowerCase());
    } catch {
      /* Campaign discovery is a convenience; binding still validates itself. */
    }
    for (const save of saves) {
      if (existing.has(String(save.filename || "").toLowerCase())) continue;
      await api.bindCampaignFile({
        filename: save.filename,
        name: campaignName(save.filename),
      });
      bound.push(save.filename);
    }
  }
  return { imported, bound };
}
