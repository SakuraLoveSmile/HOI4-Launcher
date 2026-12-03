"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const load = () => import("../src/mod-category.mjs");

test("total conversion wins over everything else", async () => {
  const { classifyMod } = await load();
  assert.equal(
    classifyMod({ replacePaths: ["history/states"] }),
    "total-conversion",
  );
  assert.equal(
    classifyMod({ replacePaths: ["a", "b", "c", "d", "e"] }),
    "total-conversion",
  );
  assert.equal(
    classifyMod({ tags: ["Total Conversion"], rootEntries: ["localisation"] }),
    "total-conversion",
  );
});

test("a localisation-only mod is a translation", async () => {
  const { classifyMod } = await load();
  assert.equal(classifyMod({ rootEntries: ["localisation"] }), "translation");
  assert.equal(classifyMod({ tags: ["Translation"] }), "translation");
  assert.equal(
    classifyMod({ rootEntries: ["localisation", "descriptor.mod"] }),
    "translation",
  );
});

test("interface, music and graphics follow the folder rules", async () => {
  const { classifyMod } = await load();
  assert.equal(classifyMod({ rootEntries: ["interface"] }), "interface");
  assert.equal(
    classifyMod({ rootEntries: ["gfx", "interface"] }),
    "interface",
  );
  assert.equal(
    classifyMod({ rootEntries: ["music", "sound", "localisation"] }),
    "music",
  );
  assert.equal(classifyMod({ tags: ["Sound"] }), "music");
  assert.equal(
    classifyMod({ rootEntries: ["gfx", "portraits", "localisation"] }),
    "graphics",
  );
  assert.equal(classifyMod({ tags: ["Graphics"] }), "graphics");
});

test("anything else is mechanics", async () => {
  const { classifyMod } = await load();
  assert.equal(classifyMod({ rootEntries: ["common", "events"] }), "mechanics");
  assert.equal(classifyMod({}), "mechanics");
  assert.equal(
    classifyMod({ rootEntries: ["gfx", "common"] }),
    "mechanics",
  );
});

test("an archive mod is judged by its tags only", async () => {
  const { classifyMod } = await load();
  assert.equal(
    classifyMod({ archived: true, rootEntries: ["localisation"] }),
    "mechanics",
  );
  assert.equal(classifyMod({ archived: true, tags: ["Translation"] }), "translation");
});
