// "收入仓库" (docs/mod-repository.md 6.2) from 发现模组, 模组管理 and the mod menu.
// The first time it asks for the repository folder; a cancelled picker returns null
// so no toast appears.
export async function adoptIntoRepository(api, modIds) {
  const repository = await api.getModRepository();
  if (!repository?.root || !repository.available) {
    const chosen = await api.chooseModRepository();
    if (!chosen) return null;
  }
  const result = await api.adoptMods({ modIds });
  const done = result.results.filter((item) => item.ok);
  // Nothing copied is a failure, so the page shows it as one.
  if (!done.length)
    throw new Error(
      result.results.find((item) => !item.ok)?.error || "收入仓库失败。",
    );
  return result;
}

// One line for the toast: how many were copied, what happened to the playset,
// and the first reason something was left out. perform() calls this even when the
// picker was cancelled, so a null result means no toast.
export function adoptionSummary(t, message, result) {
  if (!result) return null;
  const done = result.results.filter((item) => item.ok).length;
  const failed = result.results.filter((item) => !item.ok);
  const parts = [t("已收入仓库：{0} 个模组。", { 0: done })];
  if (result.replaced?.length) parts.push(t("当前播放集已改用仓库版本。"));
  if (result.otherPlaysets)
    parts.push(
      t("另有 {0} 个播放集仍使用原版。", { 0: result.otherPlaysets }),
    );
  if (failed.length)
    parts.push(
      t("{0} 个没有收入：{1}", {
        0: failed.length,
        1: message(failed[0].error),
      }),
    );
  return parts.join(" ");
}

// Whether a library entry can be copied into the repository at all.
export const adoptable = (mod) =>
  Boolean(
    mod?.available &&
      !mod.projectId &&
      !/^local:ironclad_project_/.test(mod.id),
  );
