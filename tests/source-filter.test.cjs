"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

// The source picker in 创建二改项目 lists every installed mod, so it needs a
// filter. Keeping that filter honest is easy to get wrong in either direction,
// and both mistakes are silent: the wrong list, or a form that shows "no source
// selected" while still creating from the previous one.
test("the source filter narrows by name, original name and Workshop ID", async () => {
  const { filterSources } = await import("../src/source-filter.mjs");
  const sources = [
    { id: "workshop:1", name: "Kaiserreich", originalName: "Kaiserreich" },
    { id: "workshop:2", name: "英国重置", originalName: "Britain Redux" },
    { id: "local:3.mod", name: "本地工具", remoteId: null },
  ];
  assert.equal(filterSources(sources, "", null).length, 3);
  assert.equal(filterSources(sources, "kaiser", null).length, 1);
  assert.equal(filterSources(sources, "英国", null).length, 1);
  assert.equal(filterSources(sources, "Britain", null).length, 1);
  assert.equal(filterSources(sources, "  BRITAIN  ", null).length, 1);
  assert.equal(filterSources(sources, "nothing-matches", null).length, 0);
});

test("a filtered-out selection stays listed so the form never lies", async () => {
  const { filterSources } = await import("../src/source-filter.mjs");
  const sources = [
    { id: "workshop:1", name: "Kaiserreich" },
    { id: "workshop:2", name: "英国重置" },
  ];
  // The user picked the first mod, then typed a filter that excludes it. The
  // <select> must still be able to show what will actually be used.
  const list = filterSources(sources, "英国", "workshop:1");
  assert.equal(list.length, 2);
  assert.equal(list[0].id, "workshop:1");
  assert.equal(list[1].id, "workshop:2");
  // A selection that does match is not duplicated.
  const matching = filterSources(sources, "kaiser", "workshop:1");
  assert.deepEqual(
    matching.map((mod) => mod.id),
    ["workshop:1"],
  );
  // No selection at all behaves like a plain filter.
  assert.equal(filterSources(sources, "英国", "").length, 1);
  // An unknown selection cannot resurrect anything.
  assert.equal(filterSources(sources, "英国", "workshop:404").length, 1);
});
