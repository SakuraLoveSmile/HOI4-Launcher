"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

// Round 43 measured that deleting the active playset switched the next launch to
// playsets[0] while neither the dialog nor the toast said so: 自用 (3 mods) was replaced
// by 原版 (0 mods) and the toast read only "播放集已删除".
test("the successor is named, so the dialog can promise it before the press", async () => {
  const { deleteOutcome } = await import("../src/playset-delete.mjs");
  const outcome = deleteOutcome({
    activeId: "mine",
    playsets: [
      { id: "vanilla", name: "原版", modOrder: [], modIds: [] },
      {
        id: "mine",
        name: "自用",
        modOrder: ["a", "b", "c"],
        modIds: ["a", "b", "c"],
      },
      { id: "eight", name: "八抗", modOrder: ["x"], modIds: ["x"] },
    ],
  });
  assert.equal(outcome.removed.name, "自用");
  // The renderer switches to playsets[0], which is 原版 — not the neighbour 八抗.
  assert.equal(outcome.next.name, "原版");
  assert.equal(outcome.canDelete, true);
  assert.equal(outcome.memberRemoved, 3);
  assert.equal(outcome.enabledRemoved, 3);
});

test("the last playset cannot be deleted and has no successor", async () => {
  const { deleteOutcome } = await import("../src/playset-delete.mjs");
  const outcome = deleteOutcome({
    activeId: "only",
    playsets: [{ id: "only", name: "唯一", modOrder: [], modIds: [] }],
  });
  assert.equal(outcome.canDelete, false);
  assert.equal(outcome.next, null);
  assert.equal(outcome.memberRemoved, 0);
});

test("modOrder is counted even when it is absent", async () => {
  const { deleteOutcome } = await import("../src/playset-delete.mjs");
  const outcome = deleteOutcome({
    activeId: "b",
    playsets: [
      { id: "a", name: "A" },
      { id: "b", name: "B", modIds: ["x", "y"] },
    ],
  });
  assert.equal(outcome.memberRemoved, 2);
  assert.equal(outcome.enabledRemoved, 2);
  assert.equal(outcome.next.name, "A");
});

test("an unknown active id deletes nothing", async () => {
  const { deleteOutcome } = await import("../src/playset-delete.mjs");
  const outcome = deleteOutcome({
    activeId: "missing",
    playsets: [{ id: "a", name: "A", modOrder: [], modIds: [] }],
  });
  assert.equal(outcome.removed, null);
  assert.equal(outcome.canDelete, false);
});

test("junk input never throws", async () => {
  const { deleteOutcome } = await import("../src/playset-delete.mjs");
  assert.equal(deleteOutcome({}).canDelete, false);
  assert.equal(deleteOutcome({ playsets: null, activeId: "x" }).next, null);
  assert.equal(deleteOutcome({ playsets: [], activeId: null }).removed, null);
});
