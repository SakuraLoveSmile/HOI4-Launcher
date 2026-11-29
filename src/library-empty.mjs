// The mod library can be emptied by three independent filters: the name search box, the
// source tab (全部/工坊/PDX/本地) and the status select (未加入/已启用/缺失/版本不匹配).
// Measured in round 41: whatever the cause, the empty state always said
//   "没有找到匹配的模组 试试其他名称，或切换模组来源。"
// which is wrong whenever the status select is the one hiding everything — switching
// the source tab or retyping the name cannot bring a single row back. There was also no
// way to clear the filters from where the message appears.
//
// This module names the filter that is actually responsible, by asking the caller how
// many rows each relaxed combination would produce.
const LABELS = { query: "query", source: "source", status: "status" };

export function explainEmpty({ countWith, query, source, status }) {
  const causes = [];
  // Relax one filter at a time, keeping the others: that identifies the culprits.
  if (query && countWith({ query: "" }) > 0) causes.push(LABELS.query);
  if (source !== "all" && countWith({ source: "all" }) > 0)
    causes.push(LABELS.source);
  if (status !== "all" && countWith({ status: "all" }) > 0)
    causes.push(LABELS.status);
  // Any active filter the user can clear, even when it is not the sole culprit.
  const active = [
    query ? LABELS.query : null,
    source !== "all" ? LABELS.source : null,
    status !== "all" ? LABELS.status : null,
  ].filter(Boolean);
  return {
    causes,
    active,
    // Only offer 清除筛选 when there is something to clear.
    canReset: active.length > 0,
    // No filter is set yet the list is empty: the library itself has no matching mods.
    unfiltered: active.length === 0,
  };
}
