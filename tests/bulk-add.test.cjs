"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

// Bulk add is the one control on the mods page that can change hundreds of rows in
// a single press. The rule that decides whether it asks first is worth pinning
// down: a regression here silently re-enables "one click decides the next launch".
test("bulk add asks for confirmation once it would change many rows", async () => {
  const { bulkAddState, BULK_ADD_THRESHOLD } = await import(
    "../src/bulk-add.mjs"
  );
  assert.equal(bulkAddState(0).confirm, false);
  assert.equal(bulkAddState(1).confirm, false);
  assert.equal(bulkAddState(BULK_ADD_THRESHOLD - 1).confirm, false);
  assert.equal(bulkAddState(BULK_ADD_THRESHOLD).confirm, true);
  assert.equal(bulkAddState(349).confirm, true);
  // Junk input must not enable a silent bulk change.
  assert.equal(bulkAddState(Number.NaN).confirm, false);
  assert.equal(bulkAddState(-5).count, 0);
});

test("the count is in the label before the press", async () => {
  const { bulkAddState } = await import("../src/bulk-add.mjs");
  // One mod keeps the original wording ("加入筛选结果"); anything more states the
  // number, because the decision has to be possible before clicking.
  assert.equal(bulkAddState(0).showCount, false);
  assert.equal(bulkAddState(1).showCount, false);
  assert.equal(bulkAddState(2).showCount, true);
  assert.equal(bulkAddState(349).showCount, true);
  assert.equal(bulkAddState(349).count, 349);
});
