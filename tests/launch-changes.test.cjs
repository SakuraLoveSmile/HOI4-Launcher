"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { computeChanges } = require("../electron/launch-changes.cjs");

const member = (id, extra = {}) => ({
  id,
  name: id,
  source: "workshop",
  enabled: true,
  stamp: "fs:1:2:3",
  ...extra,
});

const baseline = (members, extra = {}) => ({
  id: "record-1",
  startedAt: "2026-01-01T00:00:00.000Z",
  playsetName: "自用",
  exit: { status: "exited", code: 0, crashed: false },
  members,
  dlcIds: [],
  gameVersion: "1.19.5.0",
  launchMode: "normal",
  ...extra,
});

const current = (members, extra = {}) => ({
  members,
  enabledDlcIds: [],
  gameVersion: "1.19.5.0",
  launchMode: "normal",
  ...extra,
});

test("no baseline means nothing to compare", () => {
  assert.deepEqual(computeChanges({ baseline: null, current: current([]) }), {
    baseline: null,
  });
});

test("an unchanged playset produces no items and no restore", () => {
  const members = [member("a"), member("b")];
  const result = computeChanges({
    baseline: baseline(members),
    current: current(members),
  });
  assert.deepEqual(result.items, []);
  assert.equal(result.restore, null);
});

test("added and removed members are reported with their position", () => {
  const result = computeChanges({
    baseline: baseline([member("a"), member("b")]),
    current: current([member("a"), member("c")]),
  });
  assert.deepEqual(
    result.items.map((item) => item.kind),
    ["added", "removed"],
  );
  assert.equal(result.items[0].name, "c");
  assert.equal(result.items[1].previousPosition, 2);
});

test("reordering reports the members that left the longest stable run", () => {
  const result = computeChanges({
    baseline: baseline([member("a"), member("b"), member("c")]),
    current: current([member("b"), member("c"), member("a")]),
  });
  const moved = result.items.filter((item) => item.kind === "moved");
  assert.equal(moved.length, 1);
  assert.equal(moved[0].name, "a");
  assert.equal(moved[0].before, null);
});

test("enabling and disabling are separate kinds", () => {
  const result = computeChanges({
    baseline: baseline([member("a"), member("b", { enabled: false })]),
    current: current([member("a", { enabled: false }), member("b")]),
  });
  assert.deepEqual(
    result.items.map((item) => [item.kind, item.name]),
    [
      // Switches share one group, ordered by the current load order.
      ["disabled", "a"],
      ["enabled", "b"],
    ],
  );
});

test("a changed content stamp is an update, and updates alone cannot be restored", () => {
  const result = computeChanges({
    baseline: baseline([member("a", { stamp: "fs:1:2:3" })]),
    current: current([member("a", { stamp: "fs:9:2:3", updatedAt: 99 })]),
  });
  assert.deepEqual(
    result.items.map((item) => item.kind),
    ["updated"],
  );
  assert.equal(result.items[0].updatedAt, 99);
  assert.equal(result.restore, null);
});

test("DLC, game version and launch mode have their own items", () => {
  const result = computeChanges({
    baseline: baseline([member("a")], { dlcIds: ["d1"] }),
    current: current([member("a")], {
      enabledDlcIds: ["d1", "d2"],
      gameVersion: "1.19.6.0",
      launchMode: "debug",
    }),
  });
  assert.deepEqual(
    result.items.map((item) => item.kind),
    ["dlc", "game", "mode"],
  );
  assert.equal(result.items[0].enabledCount, 1);
  assert.equal(result.items[0].disabledCount, 0);
  assert.deepEqual([result.items[1].from, result.items[1].to], [
    "1.19.5.0",
    "1.19.6.0",
  ]);
  assert.equal(result.items[2].to, "debug");
});

test("restore rebuilds the order and enabled set, skipping mods no longer installed", () => {
  const result = computeChanges({
    baseline: baseline([member("a"), member("b", { enabled: false }), member("c")]),
    current: current([member("a"), member("b")]),
    libraryHas: (id) => id !== "c",
  });
  assert.deepEqual(result.restore, {
    modOrder: ["a", "b"],
    modIds: ["a"],
    disabledDlcIds: null,
    skippedNames: ["c"],
  });
});

test("items follow the spec's order: added, removed, moved, switches, updates", () => {
  const result = computeChanges({
    baseline: baseline([
      member("a"),
      member("b"),
      member("c", { enabled: false }),
      member("d", { stamp: "fs:1" }),
    ]),
    current: current([
      member("b"),
      member("a"),
      member("c"),
      member("d", { stamp: "fs:2" }),
      member("e"),
    ]),
  });
  assert.deepEqual(
    result.items.map((item) => item.kind),
    ["added", "moved", "enabled", "updated"],
  );
});
