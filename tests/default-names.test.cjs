"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

// The built-in default playset and version instance are stored with Chinese names
// ("默认预设", "默认版本") and were rendered verbatim: a German first run showed
// "Übersicht … 默认版本" side by side (measured in round 28 with --lang=de-DE).
//
// Only the *built-in* defaults are translated, and only while they still carry the
// original name — once the user renames either one, that name is theirs.
const translate = (key) =>
  ({
    默认预设: "Default playset",
    默认版本: "Default version",
  })[key] ?? key;

test("the built-in default names follow the UI language", async () => {
  const { builtInLabel } = await import("../src/default-names.mjs");
  assert.equal(
    builtInLabel("默认预设", "default", translate),
    "Default playset",
  );
  assert.equal(
    builtInLabel("默认版本", "default", translate),
    "Default version",
  );
});

test("a renamed default keeps the user's own text", async () => {
  const { builtInLabel } = await import("../src/default-names.mjs");
  // Renaming produces a new literal name on the same id.
  assert.equal(
    builtInLabel("我的主力预设", "default", translate),
    "我的主力预设",
  );
  // A non-default id is never translated, even if it happens to use the same words.
  assert.equal(builtInLabel("默认预设", "playset-2", translate), "默认预设");
});

test("empty and missing names pass through unchanged", async () => {
  const { builtInLabel } = await import("../src/default-names.mjs");
  for (const value of [undefined, null, "", 42])
    assert.equal(builtInLabel(value, "default", translate), value);
});
