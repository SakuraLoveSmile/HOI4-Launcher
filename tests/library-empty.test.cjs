"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

// Round 41 measured the empty state of the mod library: whatever the cause, it said
// "试试其他名称，或切换模组来源。" — even when the status select was what emptied the
// list, so neither retyping the name nor switching the source tab could bring a row
// back. It also never offered a way to clear the filters from where the message is.
test("the status filter is named when it is the one hiding everything", async () => {
  const { explainEmpty } = await import("../src/library-empty.mjs");
  const result = explainEmpty({
    query: "",
    source: "all",
    status: "unavailable",
    // Relaxing the status brings rows back; nothing else is set.
    countWith: (patch) => (patch.status === "all" ? 16 : 0),
  });
  assert.deepEqual(result.causes, ["status"]);
  assert.deepEqual(result.active, ["status"]);
  assert.equal(result.canReset, true);
  assert.equal(result.unfiltered, false);
});

test("several active filters are all reported", async () => {
  const { explainEmpty } = await import("../src/library-empty.mjs");
  const result = explainEmpty({
    query: "zzz",
    source: "pdx",
    status: "incompatible",
    // Any single relaxation is still empty; relaxing source alone would help.
    countWith: (patch) => (patch.source === "all" ? 3 : 0),
  });
  assert.deepEqual(result.causes, ["source"]);
  assert.deepEqual(result.active, ["query", "source", "status"]);
  assert.equal(result.canReset, true);
});

test("an empty library with no filters is not a filter problem", async () => {
  const { explainEmpty } = await import("../src/library-empty.mjs");
  const result = explainEmpty({
    query: "",
    source: "all",
    status: "all",
    countWith: () => 0,
  });
  assert.deepEqual(result.causes, []);
  assert.deepEqual(result.active, []);
  assert.equal(result.canReset, false);
  assert.equal(result.unfiltered, true);
});

test("a search that matches nothing names the search box", async () => {
  const { explainEmpty } = await import("../src/library-empty.mjs");
  const result = explainEmpty({
    query: "zzzzz",
    source: "all",
    status: "all",
    countWith: (patch) => (patch.query === "" ? 16 : 0),
  });
  assert.deepEqual(result.causes, ["query"]);
  assert.deepEqual(result.active, ["query"]);
});

test("relaxing counts are queried independently for each active filter", async () => {
  const { explainEmpty } = await import("../src/library-empty.mjs");
  const asked = [];
  explainEmpty({
    query: "a",
    source: "workshop",
    status: "enabled",
    countWith: (patch) => {
      asked.push(patch);
      return 0;
    },
  });
  // One probe per active filter, each relaxing exactly one dimension.
  assert.deepEqual(asked, [
    { query: "" },
    { source: "all" },
    { status: "all" },
  ]);
});
