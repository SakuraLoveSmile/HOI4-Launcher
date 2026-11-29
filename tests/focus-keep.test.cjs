"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

// Every control that saves is rendered with `disabled={busy}`, and a disabled
// element cannot hold focus — the browser moves it to <body> and never puts it back.
// Round 29 measured this on the real app for the language selector, the launch-mode
// selector and a DLC switch: all three ended with `document.activeElement === BODY`.
//
// These tests cover the pure helpers against a small fake DOM. The mismatched-index
// case below is the bug that made a DLC switch inside `<article>` unrecoverable while
// a bare `<select>` in the hero recovered fine.
function makeDoc() {
  const root = { tagName: "BODY", children: [], parentElement: null };
  const doc = {
    body: root,
    activeElement: root,
    documentElement: root,
    querySelectorAll: (tag) =>
      findAll(root).filter((node) => node.tagName === tag.toUpperCase()),
  };
  root.ownerDocument = doc;
  const findAll = (node) => [
    ...node.children,
    ...node.children.flatMap((child) => findAll(child)),
  ];
  const make = (tag, attributes = {}, parent = root) => {
    const node = {
      tagName: tag.toUpperCase(),
      children: [],
      parentElement: parent,
      ownerDocument: doc,
      disabled: false,
      getAttribute(name) {
        return Object.hasOwn(attributes, name) ? attributes[name] : null;
      },
      focus() {
        if (this.disabled) return;
        doc.activeElement = this;
      },
    };
    parent.children.push(node);
    return node;
  };
  return { doc, root, make };
}

function reset(doc, root) {
  doc.activeElement = root;
}

test("focus is restored to the control that saved", async () => {
  const { captureFocus, restoreFocus } = await import("../src/focus-keep.mjs");
  const { doc, root, make } = makeDoc();
  const select = make("select", { "aria-label": "界面语言" });
  select.focus();
  const entry = captureFocus(doc);
  // Both a stable attribute and a structural path are recorded: a language switch
  // changes the label the attribute lookup would use, so the path is the fallback
  // that actually restores focus.
  assert.equal(entry.tag, "select");
  assert.equal(entry.attribute, "aria-label");
  assert.equal(entry.value, "界面语言");
  assert.ok(Array.isArray(entry.path) && entry.path.length > 0);
  // The save disables it and the browser drops focus to body.
  select.disabled = true;
  reset(doc, root);
  select.disabled = false;
  assert.equal(restoreFocus(entry, doc), true);
  assert.equal(doc.activeElement, select);
});

test("focus is NOT stolen back after the user moves on", async () => {
  const { captureFocus, restoreFocus } = await import("../src/focus-keep.mjs");
  const { doc, root, make } = makeDoc();
  const select = make("select", { "aria-label": "界面语言" });
  const other = make("button", { "aria-label": "刷新资料" });
  select.focus();
  const entry = captureFocus(doc);
  // While the save runs the user tabs to another control.
  other.focus();
  assert.equal(restoreFocus(entry, doc), false);
  assert.equal(doc.activeElement, other);
  void root;
});

test("a control nested in mixed-tag parents is found by position", async () => {
  const { captureFocus, restoreFocus } = await import("../src/focus-keep.mjs");
  const { doc, root, make } = makeDoc();
  // <article> with a div, an h3 and a button — exactly the DLC card shape. Recording
  // same-tag indexes and then indexing all children is what broke this in round 29.
  const article = make("article", {}, root);
  make("div", {}, article);
  make("h3", {}, article);
  const toggle = make("button", {}, article);
  make("div", {}, article);
  toggle.focus();
  const entry = captureFocus(doc);
  assert.equal(entry.attribute, undefined);
  assert.ok(Array.isArray(entry.path));
  reset(doc, root);
  assert.equal(restoreFocus(entry, doc), true);
  assert.equal(doc.activeElement, toggle);
});

test("a renamed control is still restored through its path", async () => {
  const { captureFocus, restoreFocus } = await import("../src/focus-keep.mjs");
  const { doc, root, make } = makeDoc();
  const card = make("div", {}, root);
  const toggle = make("button", { "aria-label": "停用 DLC Alpha" }, card);
  toggle.focus();
  const entry = captureFocus(doc);
  // Toggling rewrites the label — the attribute lookup now misses.
  reset(doc, root);
  toggle.getAttribute = (name) =>
    name === "aria-label" ? "启用 DLC Alpha" : null;
  assert.equal(restoreFocus(entry, doc), true);
  assert.equal(doc.activeElement, toggle);
});

test("a vanished or disabled target is left alone", async () => {
  const { captureFocus, restoreFocus } = await import("../src/focus-keep.mjs");
  const { doc, root, make } = makeDoc();
  const select = make("select", { "aria-label": "界面语言" });
  select.focus();
  const entry = captureFocus(doc);
  reset(doc, root);
  // Still there but disabled: focusing it would be a no-op anyway, so report false
  // rather than pretending it worked.
  select.disabled = true;
  assert.equal(restoreFocus(entry, doc), false);
  // Removed from the tree entirely.
  root.children.length = 0;
  select.disabled = false;
  assert.equal(restoreFocus(entry, doc), false);
});

test("nothing to restore is reported as false, not thrown", async () => {
  const { captureFocus, restoreFocus } = await import("../src/focus-keep.mjs");
  const { doc } = makeDoc();
  doc.activeElement = doc.body;
  assert.equal(captureFocus(doc), null);
  assert.equal(restoreFocus(null, doc), false);
  assert.equal(restoreFocus({ tag: "select", path: [9] }, doc), false);
});

test("a save that takes several frames still restores focus", async () => {
  const { captureFocus, restoreFocusWhenReady } = await import(
    "../src/focus-keep.mjs"
  );
  const { doc, root, make } = makeDoc();
  const select = make("select", { "aria-label": "界面语言" });
  select.focus();
  const entry = captureFocus(doc);
  // The control is disabled for the first three attempts: a single-frame delay would
  // give up here, which is what made the hero selector flaky in round 29.
  select.disabled = true;
  reset(doc, root);
  let frames = 0;
  const pending = [];
  const cancel = restoreFocusWhenReady(entry, doc, (fn) => pending.push(fn));
  while (pending.length) {
    const step = pending.shift();
    frames += 1;
    if (frames === 4) select.disabled = false;
    step();
  }
  cancel();
  assert.equal(select.disabled, false);
  assert.equal(doc.activeElement, select);
  assert.ok(frames >= 4, `expected retries, saw ${frames}`);
});
