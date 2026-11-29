// Deleting the playset you are using silently changes what the next launch loads.
//
// Measured in round 43: the active playset 自用 (3 enabled mods) was deleted and the
// active selection switched to 原版 (0 mods) — the toast said only "播放集已删除" and
// the delete dialog never named the successor. The user's next click on 启动游戏 would
// silently launch a different loadout.
//
// This module decides what the dialog promises before the press, and what the toast
// says afterwards.
export function deleteOutcome({ playsets, activeId }) {
  const list = Array.isArray(playsets) ? playsets : [];
  const index = list.findIndex((item) => item.id === activeId);
  const removed = index >= 0 ? list[index] : null;
  const remaining = list.filter((item) => item.id !== activeId);
  // The renderer switches to playsets[0]; keep this in one place so the dialog, the
  // write and the toast cannot disagree.
  const next = remaining[0] || null;
  return {
    removed,
    next,
    // Nothing left to switch to: the delete button is disabled for this case, but the
    // function stays total so a caller cannot read `next.name` off a null.
    canDelete: Boolean(removed) && remaining.length > 0,
    enabledRemoved: removed ? (removed.modIds || []).length : 0,
    memberRemoved: removed
      ? (removed.modOrder || removed.modIds || []).length
      : 0,
  };
}
