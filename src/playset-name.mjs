// Round 42 measured two ways to end up with two playsets that cannot be told apart:
//   1. 复制当前播放集 prefilled the dialog with the SAME name, so pressing 创建播放集
//      straight away produced "默认预设 / 原版 / 默认预设";
//   2. 重命名当前播放集 accepted a name that already existed ("原版 / 原版").
// The dropdown, the overview card and the launch summary all identify a playset by its
// name, so a duplicate makes them indistinguishable. Nothing rejected it: neither the
// renderer nor the backend.
const MAX_NAME = 128;

export function normalizePlaysetName(value) {
  return typeof value === "string" ? value.trim() : "";
}

// True when `name` is already used by a playset other than `exceptId`.
export function duplicatePlaysetName(name, playsets, exceptId = null) {
  const wanted = normalizePlaysetName(name);
  if (!wanted) return false;
  return (playsets || []).some(
    (item) =>
      item &&
      item.id !== exceptId &&
      normalizePlaysetName(item.name) === wanted,
  );
}

// "我的 1936" → "我的 1936 (2)" → "我的 1936 (3)". Keeps the base name intact so the
// copy is recognisable, and stays inside the 128-character field limit.
export function uniquePlaysetName(base, playsets) {
  const names = new Set(
    (playsets || []).map((item) => normalizePlaysetName(item?.name)),
  );
  const wanted = normalizePlaysetName(base) || "播放集";
  if (!names.has(wanted)) return wanted;
  for (let index = 2; index < 1000; index += 1) {
    const suffix = ` (${index})`;
    const candidate = wanted.slice(0, MAX_NAME - suffix.length) + suffix;
    if (!names.has(candidate)) return candidate;
  }
  return wanted.slice(0, MAX_NAME);
}

export { MAX_NAME };
