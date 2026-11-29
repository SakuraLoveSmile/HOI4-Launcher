// "加入筛选结果" turns the whole filtered library into enabled members in one press.
// With the default filter on a real library that is 349 of 395 mods — a single
// stray click decided what the next game launch would load, and the button stated
// no count at all. Above a small number the action now states the count in its own
// label and asks for confirmation, matching the bulk-disable button.
export const BULK_ADD_THRESHOLD = 10;

export function bulkAddState(count) {
  const total = Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
  return {
    // Confirm once the press would change more than a handful of rows.
    confirm: total >= BULK_ADD_THRESHOLD,
    // The count belongs in the label: the decision has to be possible *before*
    // the press, not only in the dialog behind it. The caller picks one of two
    // literal catalog ids so the i18n coverage check can still see them.
    showCount: total > 1,
    count: total,
  };
}
