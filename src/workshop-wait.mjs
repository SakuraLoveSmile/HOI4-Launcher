// "Waiting for Workshop updates" (roadmap-3 contract 15.3, shell.md 3.1).
// Shared by the renderer's launch dock and the main-process jump-list launch so both
// apply exactly the same rule: enabled Steam mods of the playset that are still
// downloading, waiting in Steam's queue, or have an update not downloaded yet.

function bytes(value) {
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

// `skip` lists mod IDs the launch does not take from Steam: items served from the
// launcher's own download library (docs/mod-repository.md 5.3) never wait for Steam.
export function workshopWaitState(
  enabledModIds = [],
  items = [],
  { skip = [] } = {},
) {
  const skipped = new Set(Array.isArray(skip) ? skip : []);
  const enabled = new Set();
  for (const id of Array.isArray(enabledModIds) ? enabledModIds : []) {
    if (typeof id !== "string" || !id.startsWith("workshop:")) continue;
    if (skipped.has(id)) continue;
    enabled.add(id.slice("workshop:".length));
  }
  const waiting = [];
  let downloadedBytes = 0;
  let totalBytes = 0;
  for (const item of Array.isArray(items) ? items : []) {
    if (!item || !enabled.has(String(item.id))) continue;
    if (!(item.downloading || item.needsUpdate || item.pending)) continue;
    waiting.push(item);
    // Contract 15.3: progress is the downloaded share of these entries. Entries
    // without a usable byte count contribute nothing to either side.
    const total = bytes(item.totalBytes);
    if (total > 0) {
      totalBytes += total;
      downloadedBytes += Math.min(bytes(item.downloadedBytes), total);
    }
  }
  const percent =
    totalBytes > 0
      ? Math.max(
          0,
          Math.min(100, Math.round((downloadedBytes / totalBytes) * 100)),
        )
      : 0;
  return {
    waiting: waiting.length > 0,
    count: waiting.length,
    percent,
    downloadedBytes,
    totalBytes,
    items: waiting,
  };
}

// Jump-list launches run in the main process before the dock exists. Missing Steam
// state (worker not started, client not connected) must fail open rather than block.
export function jumpListWaitState({
  enabled = true,
  playset,
  steamState,
  skip = [],
} = {}) {
  if (enabled === false) return workshopWaitState([], []);
  return workshopWaitState(playset?.modIds || [], steamState?.items || [], {
    skip,
  });
}

// Library entries of the scanned mod list, as wait-state skip IDs.
export function libraryModIds(mods = []) {
  return (Array.isArray(mods) ? mods : [])
    .filter((mod) => mod?.origin === "library" && typeof mod.id === "string")
    .map((mod) => mod.id);
}
