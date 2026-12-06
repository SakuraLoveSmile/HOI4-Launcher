// Playset write for drop-imported projects (contract 12.3 / 5.3). Pure so the
// insertion position and enabling rule have Node coverage.

export function placeImportedMod(playset, modId, afterId) {
  if (!playset || !modId) return playset;
  const order = [...(playset.modOrder || playset.modIds || [])];
  if (!order.includes(modId)) {
    const index = afterId ? order.indexOf(afterId) : -1;
    order.splice(index >= 0 ? index + 1 : order.length, 0, modId);
  }
  const enabled = new Set(playset.modIds || []);
  enabled.add(modId);
  return {
    ...playset,
    modOrder: order,
    modIds: order.filter((id) => enabled.has(id)),
  };
}
