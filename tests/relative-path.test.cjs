"use strict";

// Relative-path normalisation (contract 16.4). These cases moved out of the Paradox
// patch-plan tests when the helper was renamed: coverage, snapshots and local projects
// all rely on the same rules, and nothing here is Paradox-specific.

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  normalizeRelativePath,
  relativePathKey,
} = require("../electron/relative-path.cjs");

const rejects = (value, options) =>
  assert.throws(() => normalizeRelativePath(value, options), {
    code: "INVALID_MANIFEST",
  });

test("ordinary relative paths pass through unchanged", () => {
  for (const name of [
    "assets/keep.bin",
    "COM10",
    "conifer",
    "nulled",
    "space name",
    "emoji-🚀",
  ])
    assert.equal(normalizeRelativePath(name), name);
  assert.equal(normalizeRelativePath("folder\\child"), "folder/child");
  assert.equal(
    normalizeRelativePath("folder\\", { directory: true }),
    "folder",
  );
});

test("escapes, device names and broken surrogates are rejected", () => {
  for (const name of [
    "../outside",
    "/root",
    "\\root",
    "C:\\outside",
    "\\\\server\\share",
    "a/../b",
    "a/./b",
    "a//b",
    ".",
    "..",
    "a:stream",
    "a?",
    "a*",
    "a<",
    "a|",
    "a.",
    "a ",
    "a\0b",
    "a\nb",
    "a\u007fb",
    "\ufffd",
    "\ud800",
    "\udc00",
    "CON",
    "nul.txt",
    "COM1.cfg",
    "LPT\u00b9.log",
    "CONIN$",
    "CONOUT$.txt",
    "CLOCK$",
    "NUL .txt",
    "folder/aux .zip",
  ])
    rejects(name);
  rejects("folder/");
});

test("component, total byte and depth limits accept the boundary", () => {
  const component = "x".repeat(255);
  assert.equal(normalizeRelativePath(component), component);
  rejects("x".repeat(256));
  const multibyte = "\u00e9".repeat(127) + "x";
  assert.equal(normalizeRelativePath(multibyte), multibyte);
  rejects("\u00e9".repeat(128) + "xx");
  assert.equal(normalizeRelativePath("a/".repeat(63) + "b"), "a/".repeat(63) + "b");
  rejects("a/".repeat(64) + "b");
});

test("the collision key folds case and Unicode aliases", () => {
  const aliases = [
    ["Data", "data"],
    ["Caf\u00e9", "Cafe\u0301"],
    ["\u03c3.txt", "\u03c2.txt"],
    ["s.txt", "\u017f.txt"],
    ["I.txt", "\u0131.txt"],
  ];
  for (const [a, b] of aliases)
    assert.equal(relativePathKey(a), relativePathKey(b));
});
