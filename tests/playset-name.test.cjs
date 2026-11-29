"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

// Round 42 measured two ways to create two playsets that cannot be told apart in the
// dropdown: 复制当前播放集 prefilled the same name and created it verbatim, and
// 重命名当前播放集 accepted an existing name. Nothing rejected either — the dropdown,
// the overview card and the launch summary all identify a playset by its name.
test("the copy dialog proposes a name that is not taken yet", async () => {
  const { uniquePlaysetName } = await import("../src/playset-name.mjs");
  const playsets = [
    { id: "a", name: "默认预设" },
    { id: "b", name: "原版" },
  ];
  assert.equal(uniquePlaysetName("默认预设", playsets), "默认预设 (2)");
  // Next copy keeps counting instead of colliding with the first copy.
  assert.equal(
    uniquePlaysetName("默认预设", [
      ...playsets,
      { id: "c", name: "默认预设 (2)" },
    ]),
    "默认预设 (3)",
  );
  // A free name is returned unchanged.
  assert.equal(uniquePlaysetName("我的 1936", playsets), "我的 1936");
});

test("surrounding whitespace does not hide a duplicate", async () => {
  const { duplicatePlaysetName } = await import("../src/playset-name.mjs");
  const playsets = [{ id: "a", name: "原版" }];
  assert.equal(duplicatePlaysetName("原版", playsets), true);
  assert.equal(duplicatePlaysetName("  原版  ", playsets), true);
  assert.equal(duplicatePlaysetName("原版 2", playsets), false);
  // Renaming a playset to its own current name is not a duplicate of itself.
  assert.equal(duplicatePlaysetName("原版", playsets, "a"), false);
  // An empty name is not a duplicate; the form disables submit for it anyway.
  assert.equal(duplicatePlaysetName("   ", playsets), false);
});

test("a very long base name stays inside the field limit", async () => {
  const { uniquePlaysetName, MAX_NAME } = await import(
    "../src/playset-name.mjs"
  );
  const long = "x".repeat(MAX_NAME);
  const result = uniquePlaysetName(long, [{ id: "a", name: long }]);
  assert.ok(result.length <= MAX_NAME, `length ${result.length}`);
  assert.ok(result.endsWith(" (2)"));
});

test("an empty base name still produces something usable", async () => {
  const { uniquePlaysetName } = await import("../src/playset-name.mjs");
  assert.equal(uniquePlaysetName("", []), "播放集");
  assert.equal(
    uniquePlaysetName("   ", [{ id: "a", name: "播放集" }]),
    "播放集 (2)",
  );
});

test("a hundred copies still produce distinct names", async () => {
  const { uniquePlaysetName } = await import("../src/playset-name.mjs");
  const playsets = [];
  const seen = new Set();
  for (let index = 0; index < 100; index += 1) {
    const name = uniquePlaysetName("默认预设", playsets);
    assert.ok(!seen.has(name), `duplicate proposal: ${name}`);
    seen.add(name);
    playsets.push({ id: `p${index}`, name });
  }
  assert.equal(seen.size, 100);
});
