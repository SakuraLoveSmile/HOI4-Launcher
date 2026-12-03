"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const mod = (id, extra = {}) => ({
  id,
  name: extra.displayName || id,
  originalName: extra.originalName || extra.displayName || id,
  remoteId: extra.remoteId ?? null,
  enabled: extra.enabled !== false,
  available: extra.available !== false,
  compatibility: extra.compatibility || "compatible",
  category: extra.category || "mechanics",
  dependencies: extra.dependencies || [],
  ...extra,
});

const load = () => import("../src/features/deps/deps.mjs");

test("references resolve by the descriptor's original name, ignoring display aliases", async () => {
  const { resolveReferences } = await load();
  const library = [
    mod("local:kaiserreich.mod", {
      originalName: "Kaiserreich",
      displayName: "凯撒帝国",
    }),
    mod("workshop:123", { originalName: "Road to 56", remoteId: "123" }),
  ];
  const resolver = resolveReferences(library);
  assert.equal(resolver.resolve("  kaiserreich ").id, "local:kaiserreich.mod");
  assert.equal(resolver.resolve("凯撒帝国"), null);
  assert.equal(resolver.resolve("123").id, "workshop:123");
  assert.equal(resolver.resolve("nope"), null);
});

test("an ambiguous name stays unresolved", async () => {
  const { resolveReferences } = await load();
  const library = [
    mod("a", { originalName: "Same" }),
    mod("b", { originalName: "same" }),
  ];
  assert.equal(resolveReferences(library).resolve("Same"), null);
});

test("a member that loads before its enabled reference is one problem per pair", async () => {
  const { analyzeDeps } = await load();
  const members = [
    mod("alpha", { dependencies: ["Beta", "Gamma"] }),
    mod("beta"),
    mod("gamma"),
  ];
  const result = analyzeDeps({ members, library: members });
  assert.equal(result.problems.count, 2);
  assert.deepEqual(
    result.problems.order.map((item) => [item.memberId, item.referenceId]),
    [
      ["alpha", "beta"],
      ["alpha", "gamma"],
    ],
  );
  assert.equal(result.problems.order[0].fixTargetId, "gamma");
});

test("a correctly ordered reference produces a neutral reference tag, not a problem", async () => {
  const { analyzeDeps } = await load();
  const members = [mod("beta"), mod("alpha", { dependencies: ["Beta"] })];
  const result = analyzeDeps({ members, library: members });
  assert.equal(result.problems.count, 0);
  assert.deepEqual(
    result.tags.get("alpha").map((tag) => tag.kind),
    ["reference"],
  );
});

test("two total-conversion mods are one problem and are tagged on both rows", async () => {
  const { analyzeDeps } = await load();
  const members = [
    mod("tno", { category: "total-conversion" }),
    mod("kaiser", { category: "total-conversion" }),
  ];
  const result = analyzeDeps({ members, library: members });
  assert.equal(result.problems.count, 1);
  assert.deepEqual(
    result.problems.conversion.map((item) => item.id),
    ["tno", "kaiser"],
  );
  for (const id of ["tno", "kaiser"])
    assert.ok(result.tags.get(id).some((tag) => tag.kind === "conversion"));
});

test("references outside the playset or switched off are neutral notes with an action", async () => {
  const { analyzeDeps } = await load();
  const library = [
    mod("alpha", { dependencies: ["Outside", "Sleeping"] }),
    mod("outside", { originalName: "Outside", enabled: false }),
    mod("sleeping", { originalName: "Sleeping", enabled: false }),
  ];
  const members = [
    mod("alpha", { dependencies: ["Outside", "Sleeping"] }),
    mod("sleeping", { originalName: "Sleeping", enabled: false }),
  ];
  const result = analyzeDeps({ members, library });
  assert.equal(result.problems.count, 0);
  assert.deepEqual(
    result.notes.map((note) => [note.kind, note.referenceId, note.action]),
    [
      ["outside", "outside", "add"],
      ["disabled", "sleeping", "enable"],
    ],
  );
});

test("more than five references merge into one neutral note", async () => {
  const { analyzeDeps } = await load();
  const names = ["a", "b", "c", "d", "e", "f"];
  const library = names.map((name) => mod(name, { originalName: name }));
  const members = [mod("alpha", { dependencies: names.map((n) => n.toUpperCase()) })];
  const result = analyzeDeps({ members, library });
  assert.equal(result.notes.length, 1);
  assert.equal(result.notes[0].kind, "many");
  assert.equal(result.notes[0].count, 6);
});

test("the 0.25.2 fixture never turns a declared reference into a problem", async () => {
  const { analyzeDeps } = await load();
  // 50 declarations, none of the referenced mods inside the playset: 0.25.2 says these
  // are load-order notes, never required prerequisites.
  const declarations = Array.from({ length: 50 }, (_, index) => "Reference " + index);
  const library = declarations.map((name, index) =>
    mod("lib-" + index, { originalName: name, enabled: false }),
  );
  const members = [mod("alpha", { dependencies: declarations })];
  const result = analyzeDeps({ members, library });
  assert.equal(result.problems.count, 0);
  assert.equal(result.notes.length, 1);
  assert.equal(result.notes[0].kind, "many");
});

test("row tags keep the spec's priority and stop at two", async () => {
  const { analyzeDeps } = await load();
  const members = [
    mod("alpha", { dependencies: ["Beta"], compatibility: "different" }),
    mod("beta", { available: false }),
  ];
  const result = analyzeDeps({ members, library: members, addedIds: ["alpha"] });
  const tags = result.tags.get("alpha").map((tag) => tag.kind);
  assert.deepEqual(tags, ["order", "compatibility"]);
  const beta = result.tags.get("beta").map((tag) => tag.kind);
  assert.deepEqual(beta, ["missing"]);
});
