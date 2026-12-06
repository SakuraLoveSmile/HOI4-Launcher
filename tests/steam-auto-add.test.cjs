"use strict";

// New subscriptions joining the current playset (roadmap-3 contract 15.3): the
// plan appends and enables, keeps already-enabled members untouched, and can be
// undone by restoring the previous playset snapshot.

const test = require("node:test");
const assert = require("node:assert/strict");

test("a new subscription is appended and enabled in the active playset", async () => {
  const { planAutoAdd } = await import("../src/steam-auto-add.mjs");
  const active = {
    id: "main",
    name: "当前",
    modIds: ["workshop:1"],
    modOrder: ["workshop:1"],
  };
  const plan = planAutoAdd(
    [active, { id: "other", name: "其他", modIds: [], modOrder: [] }],
    "main",
    "workshop:9006",
  );
  assert.equal(plan.changed, true);
  assert.deepEqual(plan.playset.modOrder, ["workshop:1", "workshop:9006"]);
  assert.deepEqual(plan.playset.modIds, ["workshop:1", "workshop:9006"]);
  assert.equal(plan.previous, active);
  // The original object is untouched, so the undo snapshot still describes it.
  assert.deepEqual(active.modIds, ["workshop:1"]);
});

test("a disabled member is enabled in place and a present member changes nothing", async () => {
  const { planAutoAdd } = await import("../src/steam-auto-add.mjs");
  const disabled = planAutoAdd(
    [
      {
        id: "a",
        name: "甲",
        modIds: [],
        modOrder: ["workshop:2", "workshop:3"],
      },
    ],
    "a",
    "workshop:2",
  );
  assert.equal(disabled.changed, true);
  assert.deepEqual(disabled.playset.modOrder, ["workshop:2", "workshop:3"]);
  assert.deepEqual(disabled.playset.modIds, ["workshop:2"]);

  const present = planAutoAdd(
    [{ id: "a", name: "甲", modIds: ["workshop:2"], modOrder: ["workshop:2"] }],
    "a",
    "workshop:2",
  );
  assert.equal(present.changed, false);
});

test("playsets without modOrder fall back to modIds and an empty list is ignored", async () => {
  const { planAutoAdd } = await import("../src/steam-auto-add.mjs");
  const plan = planAutoAdd(
    [{ id: "a", name: "甲", modIds: ["workshop:1"] }],
    "a",
    "workshop:9",
  );
  assert.deepEqual(plan.playset.modOrder, ["workshop:1", "workshop:9"]);
  assert.deepEqual(plan.playset.modIds, ["workshop:1", "workshop:9"]);
  assert.equal(planAutoAdd([], "a", "workshop:9"), null);
  assert.equal(planAutoAdd([{ id: "a" }], "a", ""), null);
});
