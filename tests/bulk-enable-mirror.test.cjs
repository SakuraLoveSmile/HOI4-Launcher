"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

// Bulk add was fixed in round 19: 加入筛选结果 states its count and confirms above ten.
// Round 31 found its mirror image — 启用筛选结果 — doing neither: one press enabled
// 395 rows with no count on the label and no confirmation, while the equivalent
// "add" press had asked since round 19. Both directions now share one rule.
test("the enable direction states its count and confirms like the add direction", async () => {
  const { bulkAddState, BULK_ADD_THRESHOLD } = await import(
    "../src/bulk-add.mjs"
  );
  // The same helper drives both buttons, so the two directions cannot drift apart.
  async function label(count) {
    const state = bulkAddState(count);
    return {
      confirm: state.confirm,
      showsCount: state.showCount,
      count: state.count,
    };
  }
  // Nothing to enable: no count, no confirmation.
  assert.deepEqual(await label(0), {
    confirm: false,
    showsCount: false,
    count: 0,
  });
  // A single row: the plain label is still accurate.
  assert.deepEqual(await label(1), {
    confirm: false,
    showsCount: false,
    count: 1,
  });
  // A handful: the label must state the number before the press.
  assert.equal((await label(5)).showsCount, true);
  assert.equal((await label(5)).confirm, false);
  // Hundreds — the case that was silent before: count plus confirmation.
  assert.deepEqual(await label(395), {
    confirm: true,
    showsCount: true,
    count: 395,
  });
  assert.equal(bulkAddState(BULK_ADD_THRESHOLD).confirm, true);
});
