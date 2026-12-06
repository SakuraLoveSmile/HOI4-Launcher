// "New subscriptions join the current playset" (roadmap-3 contract 15.3,
// features/onboarding.md 4). Pure plan so the renderer only has to save and undo.

export function planAutoAdd(playsets, activePlaysetId, modId) {
  if (!Array.isArray(playsets) || !playsets.length) return null;
  if (typeof modId !== "string" || !modId) return null;
  const active =
    playsets.find((item) => item.id === activePlaysetId) || playsets[0];
  if (!active || typeof active.id !== "string") return null;
  const order = Array.isArray(active.modOrder)
    ? [...active.modOrder]
    : [...(active.modIds || [])];
  const enabled = new Set(active.modIds || []);
  const member = order.includes(modId);
  if (member && enabled.has(modId)) return { changed: false, playset: active };
  if (!member) order.push(modId);
  enabled.add(modId);
  return {
    changed: true,
    // Contract 15.3: the subscription lands at the end of the playset and is enabled.
    playset: {
      ...active,
      modOrder: order,
      modIds: order.filter((id) => enabled.has(id)),
    },
    previous: active,
  };
}
