"use strict";

// Onboarding snapshot (roadmap-3 contract 15.2). Pure assembly: the main process
// collects raw state and this shapes it for the wizard, so the rules stay testable.

const MAX_SAVES = 3;

function buildSnapshot({ state, steam, official, saves = [], otherInstalls = [] }) {
  const game = state?.game || {};
  const paths = state?.paths || {};
  const playsets = (official?.playsets || []).map((playset) => ({
    // The official reader identifies rows by `sourceId`; the wizard and
    // importOfficialPlaysets both use that value as the import id.
    id: playset.sourceId || playset.id,
    name: playset.name,
    modCount: (playset.modIds || playset.mods || []).length,
    importableCount: playset.importableCount ?? (playset.modIds || []).length,
    pdxCount: playset.pdxCount ?? 0,
    lastUsedAt: playset.lastUsedAt || null,
  }));
  const account = steam?.account;
  return {
    game: {
      found: Boolean(game.found),
      directory: game.directory || null,
      version: game.version || null,
      source: game.source || null,
    },
    userData: {
      path: paths.userData || null,
      saveCount: saves.length,
      descriptorCount: state?.mods?.length || 0,
    },
    otherInstalls: otherInstalls.slice(0, 4),
    steam: {
      connected: Boolean(steam?.connected),
      account:
        typeof account === "string" ? account : account?.name || null,
      subscribedCount: (steam?.items || []).length,
      olderVersionCount: Number(steam?.olderVersionCount || 0),
    },
    official: { found: playsets.length > 0, playsets },
    // Contract 15.2: at most the three most recent saves.
    recentSaves: saves
      .slice()
      .sort((a, b) => Date.parse(b.modifiedAt) - Date.parse(a.modifiedAt))
      .slice(0, MAX_SAVES),
  };
}

module.exports = { buildSnapshot, MAX_SAVES };
