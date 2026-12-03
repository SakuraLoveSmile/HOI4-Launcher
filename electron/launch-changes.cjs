"use strict";

// "Since the last launch" (roadmap-3 contract 6.2). Pure: it takes the baseline record
// and the current state and describes what differs. The order of the list follows the
// spec's table, so the eye reads additions, removals, reordering, switches, updates,
// DLC, then the game itself.

function longestIncreasingSubset(values) {
  // patience sorting; returns the indices that belong to one longest increasing run
  const tails = [];
  const previous = new Array(values.length).fill(-1);
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (values[tails[middle]] < value) low = middle + 1;
      else high = middle;
    }
    if (low > 0) previous[index] = tails[low - 1];
    tails[low] = index;
  }
  const run = [];
  let cursor = tails.length ? tails[tails.length - 1] : -1;
  while (cursor >= 0) {
    run.push(cursor);
    cursor = previous[cursor];
  }
  return new Set(run);
}

function computeChanges({ baseline, current, libraryHas = () => true } = {}) {
  if (!baseline)
    return {
      baseline: null,
    };
  const items = [];
  const before = baseline.members || [];
  const after = current?.members || [];
  const beforeById = new Map(before.map((member) => [member.id, member]));
  const afterById = new Map(after.map((member) => [member.id, member]));
  const positionInBaseline = new Map();
  let enabledSeen = 0;
  for (const member of before) {
    if (!member.enabled) continue;
    enabledSeen += 1;
    positionInBaseline.set(member.id, enabledSeen);
  }

  for (const member of after) {
    if (beforeById.has(member.id)) continue;
    items.push({
      kind: "added",
      name: member.name,
      enabled: member.enabled,
    });
  }
  for (const member of [...before].reverse()) {
    if (afterById.has(member.id)) continue;
    items.push({
      kind: "removed",
      name: member.name,
      previousPosition: positionInBaseline.get(member.id) ?? null,
    });
  }

  const bothEnabled = after.filter(
    (member) => member.enabled && beforeById.get(member.id)?.enabled,
  );
  const baselineOrder = before
    .filter((member) => member.enabled && afterById.get(member.id)?.enabled)
    .map((member) => member.id);
  const rank = new Map(baselineOrder.map((id, index) => [id, index]));
  const sequence = bothEnabled.map((member) => rank.get(member.id));
  const stable = longestIncreasingSubset(sequence);
  bothEnabled.forEach((member, index) => {
    if (stable.has(index)) return;
    const following = after
      .slice(after.indexOf(member) + 1)
      .find((item) => item.enabled);
    items.push({
      kind: "moved",
      name: member.name,
      before: following ? following.name : null,
    });
  });

  for (const member of after) {
    const previous = beforeById.get(member.id);
    if (!previous) continue;
    if (previous.enabled === member.enabled)
      items.push(...updatedItem(previous, member));
    else
      items.push({
        kind: member.enabled ? "enabled" : "disabled",
        name: member.name,
      });
  }

  const enabledBefore = new Set(baseline.dlcIds || []);
  const enabledNow = new Set(current?.enabledDlcIds || []);
  const enabledCount = [...enabledNow].filter((id) => !enabledBefore.has(id)).length;
  const disabledCount = [...enabledBefore].filter((id) => !enabledNow.has(id)).length;
  if (enabledCount || disabledCount)
    items.push({ kind: "dlc", enabledCount, disabledCount });

  if ((baseline.gameVersion || "") !== (current?.gameVersion || ""))
    items.push({
      kind: "game",
      from: baseline.gameVersion || "",
      to: current?.gameVersion || "",
    });
  if ((baseline.launchMode || "normal") !== (current?.launchMode || "normal"))
    items.push({
      kind: "mode",
      to: current?.launchMode === "debug" ? "debug" : "normal",
    });

  // Restoring only makes sense when something the settings own has changed. Updated
  // mods and a new game version are facts, not settings (spec 3.2).
  const restorable = items.some((item) =>
    ["added", "removed", "moved", "disabled", "enabled", "dlc"].includes(item.kind),
  );
  const skippedNames = [];
  const modOrder = [];
  const modIds = [];
  if (restorable) {
    for (const member of before) {
      if (!libraryHas(member.id)) {
        skippedNames.push(member.name);
        continue;
      }
      modOrder.push(member.id);
      if (member.enabled) modIds.push(member.id);
    }
  }

  return {
    baseline: {
      recordId: baseline.id,
      startedAt: baseline.startedAt,
      playsetName: baseline.playsetName,
      exit: baseline.exit,
    },
    items,
    restore: restorable
      ? {
          modOrder,
          modIds,
          disabledDlcIds: baseline.disabledDlcIds ?? null,
          skippedNames,
        }
      : null,
  };
}

function updatedItem(previous, member) {
  if (!member.enabled) return [];
  if (!previous.stamp || !member.stamp || previous.stamp === member.stamp) return [];
  return [
    {
      kind: "updated",
      name: member.name,
      source: member.source,
      updatedAt: member.updatedAt ?? null,
    },
  ];
}

module.exports = { computeChanges, longestIncreasingSubset };
