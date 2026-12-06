"use strict";

// Drop-import playset placement (roadmap-3 contract 12.3/5.3).

const test = require("node:test");
const assert = require("node:assert/strict");

test("an imported project is inserted after insertAfter and enabled", async () => {
  const { placeImportedMod } = await import(
    "../src/features/drop/placement.mjs"
  );
  const playset = {
    id: "p",
    name: "Current",
    modOrder: ["a", "b", "c"],
    modIds: ["a", "c"],
  };
  const next = placeImportedMod(playset, "new", "a");
  assert.deepEqual(next.modOrder, ["a", "new", "b", "c"]);
  assert.deepEqual(next.modIds, ["a", "new", "c"]);
  assert.deepEqual(playset.modOrder, ["a", "b", "c"]);
});

test("without insertAfter the project goes to the end; missing modOrder falls back", async () => {
  const { placeImportedMod } = await import(
    "../src/features/drop/placement.mjs"
  );
  assert.deepEqual(
    placeImportedMod({ id: "p", modOrder: ["a"], modIds: ["a"] }, "new", null)
      .modOrder,
    ["a", "new"],
  );
  const fallback = placeImportedMod({ id: "p", modIds: ["a"] }, "new", "missing");
  assert.deepEqual(fallback.modOrder, ["a", "new"]);
  assert.deepEqual(fallback.modIds, ["a", "new"]);
});
