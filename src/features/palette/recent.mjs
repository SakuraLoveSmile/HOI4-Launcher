// Recent-command bookkeeping for the palette (features/command-palette.md 3.5).
// Pure so the "newest first, unique, pad to four" rules have Node coverage.

export const RECENT_LIMIT = 5;
export const RECENT_MINIMUM = 4;

// The order in command-palette.md 3.5. The caller appends the current playset and
// "检查创意工坊更新", and skips ids that are not currently available.
export const RECENT_PADDING = Object.freeze(["action.launch", "page.mods"]);

export function nextRecent(recent, entry, limit = RECENT_LIMIT) {
  if (!entry?.id) return Array.isArray(recent) ? recent.slice(0, limit) : [];
  return [
    entry,
    ...(Array.isArray(recent) ? recent : []).filter(
      (item) => item.id !== entry.id,
    ),
  ].slice(0, limit);
}

export function recentIds(recent, paddingIds, availableIds) {
  const available =
    availableIds instanceof Set ? availableIds : new Set(availableIds || []);
  const ids = [];
  for (const entry of Array.isArray(recent) ? recent : []) {
    if (!entry?.id || ids.includes(entry.id) || !available.has(entry.id))
      continue;
    ids.push(entry.id);
    if (ids.length === RECENT_LIMIT) return ids;
  }
  if (ids.length >= RECENT_MINIMUM) return ids;
  for (const id of paddingIds || []) {
    if (!id || ids.includes(id) || !available.has(id)) continue;
    ids.push(id);
    if (ids.length >= RECENT_MINIMUM) break;
  }
  return ids;
}
