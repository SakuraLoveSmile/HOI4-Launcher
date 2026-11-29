// The Paradox Mods catalog grid can be long: with a realistic result set the download
// panel — where progress, pause and cancel live — sits far below the card that was
// clicked. Measured in round 38 with 18 results: the panel was at y≈2261 in a 1000 px
// window, and pressing 下载并安装 produced no visible feedback except every card's
// button turning grey.
//
// The fix puts the progress on the card itself. This module holds that decision so it
// can be tested without a browser.
const ACTIVE = new Set([
  "queued",
  "resolving",
  "verifying",
  "downloading",
  "installing",
  "cancelling",
  "pausing",
]);

export function catalogCardState(job, modId, installed) {
  const id = String(modId);
  const mine = job && String(job.modId ?? "") === id;
  if (!mine)
    return {
      active: false,
      labelKey: installed ? "检查并更新" : "下载并安装",
      statusKey: null,
      percent: null,
    };
  const active = ACTIVE.has(job.status);
  const total = job.progress?.totalBytes || 0;
  const received = job.progress?.receivedBytes || 0;
  return {
    active,
    // While active the button must not read "下载并安装" again: the user needs to know
    // this card is the one running.
    labelKey: active ? "正在下载" : installed ? "检查并更新" : "下载并安装",
    statusKey: job.status,
    percent:
      active && total > 0
        ? Math.max(0, Math.min(100, Math.round((received / total) * 100)))
        : null,
  };
}
