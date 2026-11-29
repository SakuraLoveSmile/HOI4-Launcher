"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

// The DLC grid puts 42 switches on screen. Arrow-key navigation has to match the
// measured column count, because the same page is 2 columns wide at 1320 px and 1
// column at 1100 px.
test("grid movement follows the measured column count", async () => {
  const { nextIndex } = await import("../src/grid-nav.mjs");
  // Two columns, six items: 0 1 / 2 3 / 4 5
  assert.equal(nextIndex("ArrowRight", 0, 6, 2), 1);
  assert.equal(nextIndex("ArrowDown", 0, 6, 2), 2);
  assert.equal(nextIndex("ArrowDown", 3, 6, 2), 5);
  assert.equal(nextIndex("ArrowUp", 2, 6, 2), 0);
  assert.equal(nextIndex("ArrowLeft", 3, 6, 2), 2);
  // Single column: vertical movement is one step.
  assert.equal(nextIndex("ArrowDown", 0, 6, 1), 1);
  assert.equal(nextIndex("ArrowUp", 3, 6, 1), 2);
  // Clamping at both edges, and End/Home.
  assert.equal(nextIndex("ArrowUp", 0, 6, 2), 0);
  assert.equal(nextIndex("ArrowDown", 5, 6, 2), 5);
  assert.equal(nextIndex("End", 0, 6, 2), 5);
  assert.equal(nextIndex("Home", 5, 6, 2), 0);
  // Page keys move a screenful in whole rows.
  assert.equal(nextIndex("PageDown", 0, 42, 2), 6);
  assert.equal(nextIndex("PageUp", 6, 42, 2), 0);
  // Anything else is not a movement and must not preventDefault.
  assert.equal(nextIndex("Enter", 2, 6, 2), -1);
  assert.equal(nextIndex("ArrowDown", 0, 0, 2), -1);
});

test("column detection reads the first rendered row", async () => {
  const { columnsOf } = await import("../src/grid-nav.mjs");
  const box = (top, left) => ({
    getBoundingClientRect: () => ({
      top,
      left,
      right: left + 100,
      bottom: top + 50,
      width: 100,
      height: 50,
    }),
  });
  // Two per row.
  assert.equal(
    columnsOf([box(0, 0), box(0, 200), box(60, 0), box(60, 200)]),
    2,
  );
  // One per row.
  assert.equal(columnsOf([box(0, 0), box(60, 0), box(120, 0)]), 1);
  // Three per row, with sub-pixel jitter between cards.
  assert.equal(
    columnsOf([box(0, 0), box(0.4, 200), box(0, 400), box(60, 0)]),
    3,
  );
  assert.equal(columnsOf([]), 1);
});
