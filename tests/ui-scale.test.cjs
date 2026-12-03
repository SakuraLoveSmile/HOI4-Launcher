"use strict";

// Interface scaling rules (roadmap-3 contract 14.3).

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  STEPS,
  factorOf,
  minimumSize,
  fitStep,
  blocksZoomShortcut,
} = require("../electron/ui-scale.cjs");

test("four steps and their factors", () => {
  assert.deepEqual([...STEPS], [90, 100, 110, 125]);
  assert.equal(factorOf(90), 0.9);
  assert.equal(factorOf(125), 1.25);
  assert.equal(factorOf(50), 1);
});

test("the window minimum size follows the scale", () => {
  assert.deepEqual(minimumSize(90), { width: 900, height: 666 });
  assert.deepEqual(minimumSize(100), { width: 1000, height: 740 });
  assert.deepEqual(minimumSize(110), { width: 1100, height: 814 });
  assert.deepEqual(minimumSize(125), { width: 1250, height: 925 });
});

test("a workspace that cannot hold the step falls back to the largest that fits", () => {
  const small = { width: 1050, height: 800 };
  assert.equal(fitStep(125, small), 100);
  assert.equal(fitStep(110, small), 100);
  assert.equal(fitStep(100, small), 100);
  const wide = { width: 2000, height: 1200 };
  assert.equal(fitStep(125, wide), 125);
  assert.equal(fitStep(110, { width: 1080, height: 800 }), 100);
});

test("only Ctrl/Cmd zoom keys are swallowed", () => {
  assert.equal(blocksZoomShortcut({ type: "keyDown", control: true, key: "+" }), true);
  assert.equal(blocksZoomShortcut({ type: "keyDown", meta: true, key: "0" }), true);
  assert.equal(blocksZoomShortcut({ type: "keyDown", control: true, key: "-" }), true);
  assert.equal(
    blocksZoomShortcut({ type: "keyDown", control: true, key: "numadd" }),
    true,
  );
  assert.equal(blocksZoomShortcut({ type: "keyDown", control: false, key: "+" }), false);
  assert.equal(blocksZoomShortcut({ type: "keyDown", control: true, key: "a" }), false);
  assert.equal(blocksZoomShortcut({ type: "keyUp", control: true, key: "+" }), false);
});
