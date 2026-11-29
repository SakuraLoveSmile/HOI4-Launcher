"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

// Round 46 measured: typing notes for one play session and then switching to another
// discarded the text with no warning; switching back showed an empty box. Notes are the
// only user-authored data on the statistics page.
test("a draft survives switching to another session and back", async () => {
  const { createDrafts, draftFor, rememberDraft, hasUnsaved } = await import(
    "../src/note-drafts.mjs"
  );
  const drafts = createDrafts();
  rememberDraft(drafts, "a", "还没保存的备注", "");
  // Switching to b shows b's saved text, not a's draft.
  assert.equal(draftFor(drafts, "b", "b 的旧备注"), "b 的旧备注");
  // Back to a: the draft is still there.
  assert.equal(draftFor(drafts, "a", ""), "还没保存的备注");
  assert.equal(hasUnsaved(drafts, "a", ""), true);
  assert.equal(hasUnsaved(drafts, "b", "b 的旧备注"), false);
});

test("drafts survive a page unmount when a storage backend is available", async () => {
  const values = new Map();
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  try {
    const { createDrafts, draftFor, rememberDraft, unsavedCount } =
      await import("../src/note-drafts.mjs");
    const first = createDrafts();
    rememberDraft(first, "session-1", "还没保存的备注", "");
    assert.equal(unsavedCount(first), 1);

    // Simulate navigating away and back: a brand-new Map, backed by the same store.
    const second = createDrafts();
    assert.equal(draftFor(second, "session-1", ""), "还没保存的备注");
    assert.equal(unsavedCount(second), 1);

    // Saving clears it in both the Map and the store.
    rememberDraft(second, "session-1", "", "");
    assert.equal(unsavedCount(createDrafts()), 0);
  } finally {
    delete globalThis.localStorage;
  }
});

test("a malformed or oversized stored draft is ignored", async () => {
  const values = new Map([
    [
      "ironclad.note-drafts.v1",
      JSON.stringify([
        ["ok", "保留"],
        ["too-long", "x".repeat(5000)],
        [12, "bad id"],
        "not a pair",
      ]),
    ],
  ]);
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  try {
    const { createDrafts, unsavedCount, draftFor } = await import(
      "../src/note-drafts.mjs"
    );
    const drafts = createDrafts();
    assert.equal(unsavedCount(drafts), 1);
    assert.equal(draftFor(drafts, "ok", ""), "保留");
  } finally {
    delete globalThis.localStorage;
  }
});

test("typing the saved value back is not an unsaved change", async () => {
  const { createDrafts, draftFor, rememberDraft, hasUnsaved, unsavedCount } =
    await import("../src/note-drafts.mjs");
  const drafts = createDrafts();
  rememberDraft(drafts, "a", "abc", "");
  assert.equal(hasUnsaved(drafts, "a", ""), true);
  // The user deletes the text again: no draft, nothing unsaved.
  rememberDraft(drafts, "a", "", "");
  assert.equal(hasUnsaved(drafts, "a", ""), false);
  assert.equal(unsavedCount(drafts), 0);
  assert.equal(draftFor(drafts, "a", ""), "");
});

test("two sessions can hold drafts at the same time", async () => {
  const { createDrafts, draftFor, rememberDraft, unsavedCount } = await import(
    "../src/note-drafts.mjs"
  );
  const drafts = createDrafts();
  rememberDraft(drafts, "a", "A 的草稿", "");
  rememberDraft(drafts, "b", "B 的草稿", "B 原来的");
  assert.equal(unsavedCount(drafts), 2);
  assert.equal(draftFor(drafts, "a", ""), "A 的草稿");
  assert.equal(draftFor(drafts, "b", "B 原来的"), "B 的草稿");
});

test("junk input never throws and falls back to the saved text", async () => {
  const { createDrafts, draftFor, rememberDraft, hasUnsaved, unsavedCount } =
    await import("../src/note-drafts.mjs");
  assert.equal(draftFor(null, "a", "saved"), "saved");
  assert.equal(draftFor(createDrafts(), "missing", "saved"), "saved");
  assert.equal(draftFor(createDrafts(), "missing", null), "");
  assert.doesNotThrow(() => rememberDraft(null, "a", "x", ""));
  assert.doesNotThrow(() => rememberDraft(createDrafts(), "a", null, ""));
  assert.equal(hasUnsaved(null, "a", ""), false);
  assert.equal(unsavedCount(null), 0);
});
