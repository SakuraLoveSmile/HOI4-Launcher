"use strict";
// The error boundary offered exactly one escape: reload the window. Round 27 showed
// that a *persistent* exception (a data shape that is always wrong) crashed
// identically on every reload — `settings: null`, `playsets: "nope"` and `game: null`
// all produced byte-identical text on reload after reload. A user in that state got
// no new information and no way out.
//
// The fix escalates the message after a repeat, and counts the crashes in
// sessionStorage (survives a reload, not a restart). These tests pin the arithmetic
// and the storage behaviour — the UI suite covers the live path.
const test = require("node:test");
const assert = require("node:assert/strict");

function storage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    get size() {
      return map.size;
    },
  };
}

test("the first crash reads as stage zero", async () => {
  const { crashStage, bumpCrashCount } = await import(
    "../src/render-crash.mjs"
  );
  const store = storage();
  assert.equal(crashStage(bumpCrashCount(store)), 0);
});

test("each repeat escalates, then stays at the last stage", async () => {
  const { crashStage, bumpCrashCount } = await import(
    "../src/render-crash.mjs"
  );
  const store = storage();
  const stages = [];
  for (let i = 0; i < 5; i += 1) stages.push(crashStage(bumpCrashCount(store)));
  assert.deepEqual(stages, [0, 1, 2, 2, 2]);
});

test("the count survives a reload and clears only when the window stays up", async () => {
  const { bumpCrashCount, clearCrashCount, readCrashCount } = await import(
    "../src/render-crash.mjs"
  );
  const store = storage();
  bumpCrashCount(store);
  bumpCrashCount(store);
  // A reload keeps the same sessionStorage: the next boot must see count 2.
  assert.equal(readCrashCount(store), 2);
  clearCrashCount(store);
  assert.equal(readCrashCount(store), 0);
});

test("a blocked or hostile storage cannot break the fallback", async () => {
  const { bumpCrashCount, clearCrashCount, readCrashCount } = await import(
    "../src/render-crash.mjs"
  );
  const thrown = {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("blocked");
    },
    removeItem: () => {
      throw new Error("blocked");
    },
  };
  assert.equal(readCrashCount(thrown), 0);
  assert.equal(bumpCrashCount(thrown), 1);
  assert.doesNotThrow(() => clearCrashCount(thrown));
  // A missing storage (no argument sorts) must be handled the same way.
  assert.equal(readCrashCount(null), 0);
  assert.doesNotThrow(() => clearCrashCount(undefined));
});

test("a full or tampered counter is read as an ordinary number", async () => {
  const { readCrashCount } = await import("../src/render-crash.mjs");
  // Values a user could write by hand, or a previous version could leave behind.
  for (const value of ["not-a-number", "-4", "0", "1e9", "", " 3 "]) {
    const count = readCrashCount(storage({ "ironclad-render-crashes": value }));
    assert.ok(
      Number.isInteger(count) && count >= 0,
      `expected a non-negative integer for ${JSON.stringify(value)}`,
    );
  }
  // " 3 " is a valid number and is accepted.
  assert.equal(
    readCrashCount(storage({ "ironclad-render-crashes": " 3 " })),
    3,
  );
});
