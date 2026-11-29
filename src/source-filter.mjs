// The source picker in 创建二改项目 lists every installed mod, so it needs a
// filter. Keeping that filter honest is easy to get wrong: if the current
// selection stops matching, a plain filter drops it from the list, the <select>
// falls back to its placeholder, and the form still creates a project from the
// now-invisible previous source. What is visible has to be what is used, so the
// current choice is always kept in the list.
export function filterSources(sources, query, selectedId) {
  const text = String(query || "")
    .trim()
    .toLocaleLowerCase();
  const matched = text
    ? sources.filter((mod) =>
        `${mod.name} ${mod.originalName || ""} ${mod.remoteId || ""}`
          .toLocaleLowerCase()
          .includes(text),
      )
    : sources;
  if (!selectedId) return matched;
  const selected = sources.find((mod) => mod.id === selectedId);
  if (!selected || matched.some((mod) => mod.id === selectedId)) return matched;
  return [selected, ...matched];
}
