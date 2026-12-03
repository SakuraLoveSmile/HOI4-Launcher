"use strict";

// Pseudo locale (roadmap-3 contract 14.2): the transform itself, independent of the
// renderer wiring.

const test = require("node:test");
const assert = require("node:assert/strict");
const { pseudoText, pseudoCatalog } = require("../src/i18n-pseudo.mjs");

test("letters are replaced and the brackets plus tildes pad the length", () => {
  assert.equal(pseudoText("Start game"), "[Šţåŕţ ğåɱé ~]");
  assert.equal(pseudoText("Ready"), "[Ŕéåðý ~]");
});

test("placeholders survive untouched", () => {
  assert.equal(pseudoText("{0} mods"), "[{0} ɱôðš ~]");
  const long = pseudoText("{name} subscribed {count} mods");
  assert.match(long, /\{name\}/);
  assert.match(long, /\{count\}/);
});

test("the result is at least 140% of the original length", () => {
  for (const text of ["a", "Ready", "Start game", "Mods", "Settings and preferences"])
    assert.ok(
      pseudoText(text).length >= text.length * 1.4,
      text + " => " + pseudoText(text),
    );
});

test("a catalog keeps its keys and pseudo-fies every value", () => {
  const catalog = pseudoCatalog({ Ready: "Ready", "Start game": "Start game" });
  assert.deepEqual(Object.keys(catalog).sort(), ["Ready", "Start game"]);
  assert.equal(catalog.Ready, "[Ŕéåðý ~]");
});
