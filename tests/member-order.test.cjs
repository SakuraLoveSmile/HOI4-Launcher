"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

// Reordering a playset is the one editing gesture people repeat. Round 30 measured
// 20 rapid ↑ presses on a 398-member list applying only 5 of them (gap 120 ms) and
// 14 (gap 400 ms). Two silent causes: a press during an in-flight save is dropped by
// `perform()`'s lock, and the handler's captured `position` makes two presses in one
// tick compute the same target. These helpers make the gesture relative and coalesce
// the writes.
const ORDER = ["a", "b", "c", "d", "e"];

test("a relative move never loses the list or the item", async () => {
  const { moveBy } = await import("../src/member-order.mjs");
  assert.deepEqual(moveBy(ORDER, "d", -1), ["a", "b", "d", "c", "e"]);
  assert.deepEqual(moveBy(ORDER, "d", 1), ["a", "b", "c", "e", "d"]);
  // Repeated application actually walks the item, which the old stale-index handler
  // could not guarantee.
  let order = ORDER.slice();
  for (let i = 0; i < 3; i += 1) order = moveBy(order, "e", -1);
  assert.deepEqual(order, ["a", "e", "b", "c", "d"]);
  // Edges clamp instead of wrapping.
  assert.deepEqual(moveBy(ORDER, "a", -1), ORDER);
  assert.deepEqual(moveBy(ORDER, "e", 1), ORDER);
  // Unknown ids and empty input leave the list alone.
  assert.deepEqual(moveBy(ORDER, "zzz", -1), ORDER);
  assert.deepEqual(moveBy(undefined, "a", 1), []);
});

test("drag and drop move to an absolute index", async () => {
  const { moveTo } = await import("../src/member-order.mjs");
  assert.deepEqual(moveTo(ORDER, "e", 0), ["e", "a", "b", "c", "d"]);
  assert.deepEqual(moveTo(ORDER, "a", 4), ["b", "c", "d", "e", "a"]);
  assert.deepEqual(moveTo(ORDER, "a", 99), ["b", "c", "d", "e", "a"]);
  assert.deepEqual(moveTo(ORDER, "a", -5), ORDER);
});

test("order comparison is value based", async () => {
  const { sameOrder } = await import("../src/member-order.mjs");
  assert.equal(sameOrder(ORDER, ORDER.slice()), true);
  assert.equal(sameOrder(["a"], ["a", "b"]), false);
  assert.equal(sameOrder(["a", "b"], ["b", "a"]), false);
  assert.equal(sameOrder(null, null), true);
  assert.equal(sameOrder([], null), false);
});

test("a burst of presses collapses into one write and loses nothing", async () => {
  const { createOrderQueue } = await import("../src/member-order.mjs");
  const writes = [];
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const queue = createOrderQueue(async (value) => {
    writes.push(value.slice());
    if (writes.length === 1) await gate;
  });
  // Three presses while the first write is still in flight.
  const first = queue.enqueue(["a", "b"]);
  const second = queue.enqueue(["b", "a"]);
  const third = queue.enqueue(["b", "a", "c"]);
  assert.equal(queue.busy, true);
  release();
  await Promise.all([first, second, third]);
  // Only the newest pending value is written after the in-flight one.
  assert.deepEqual(writes, [
    ["a", "b"],
    ["b", "a", "c"],
  ]);
  assert.equal(queue.busy, false);
  assert.deepEqual(queue.latest, ["b", "a", "c"]);
});

test("a failing write is reported once and does not wedge the queue", async () => {
  const { createOrderQueue } = await import("../src/member-order.mjs");
  let attempts = 0;
  const queue = createOrderQueue(async () => {
    attempts += 1;
    if (attempts === 1) throw new Error("disk full");
  });
  await queue.enqueue(["x"]);
  assert.equal(queue.takeError()?.message, "disk full");
  assert.equal(queue.takeError(), null);
  // The next write still runs.
  await queue.enqueue(["x", "y"]);
  assert.equal(attempts, 2);
  assert.deepEqual(queue.latest, ["x", "y"]);
});

// The previewed order only decides *relative* order; the saved playset decides which
// mods are members. Rendering a stale preview made a removed mod keep its row (and
// the member count stay wrong) until the window was restarted.
test("a stale preview cannot keep a removed member on screen", async () => {
  const { mergeOrder } = await import("../src/member-order.mjs");
  // `c` was removed from the playset while the preview still listed it. The preview
  // still decides the relative order of the survivors; it just cannot resurrect `c`.
  assert.deepEqual(mergeOrder(["b", "a", "c"], ["b", "a"]), ["b", "a"]);
  assert.deepEqual(mergeOrder(["a", "b", "c"], ["b", "a"]), ["a", "b"]);
  // A member added after the preview was taken appears at the end.
  assert.deepEqual(mergeOrder(["b"], ["b", "a", "d"]), ["b", "a", "d"]);
  // Duplicates collapse and unknown ids do not leak into the playset.
  assert.deepEqual(mergeOrder(["b", "zz", "b", "a"], ["a", "b", "c"]), [
    "b",
    "a",
    "c",
  ]);
  // Missing input degrades to the saved order.
  assert.deepEqual(mergeOrder(undefined, ["a"]), ["a"]);
  assert.deepEqual(mergeOrder(["a"], undefined), []);
});

test("a drop lands on the half of the row the pointer is in", async () => {
  const { dropIndex } = await import("../src/member-order.mjs");
  const order = ["a", "b", "c", "d"];
  // Dragging down: the upper half of a row means "before it", the lower half "after".
  assert.equal(dropIndex(order, "a", "c", false), 1);
  assert.equal(dropIndex(order, "a", "c", true), 2);
  // Dragging up behaves the same way.
  assert.equal(dropIndex(order, "d", "b", false), 1);
  assert.equal(dropIndex(order, "d", "b", true), 2);
  // Empty space below the rows appends at the end.
  assert.equal(dropIndex(order, "a", null, true), 3);
  // Dropping on itself, unknown ids or a missing list does nothing.
  assert.equal(dropIndex(order, "a", "a", true), -1);
  assert.equal(dropIndex(order, "zzz", "a", true), -1);
  assert.equal(dropIndex(order, "a", "zzz", true), -1);
  assert.equal(dropIndex(undefined, "a", "b", true), -1);
});
