"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

// Round 39 measured a silent disagreement in the Paradox catalogue: after searching
// "kaiser", typing "rome" and then changing the sort issued a request for "kaiser"
// while the search box showed "rome". The box is what the user reads as "what I am
// looking at", so a re-query must never use a query they cannot see.
test("a query is pending only when the box differs from what was applied", async () => {
  const { pendingQuery } = await import("../src/catalog-search.mjs");
  assert.equal(pendingQuery("rome", "kaiser"), true);
  assert.equal(pendingQuery("kaiser", "kaiser"), false);
  // Whitespace around a submitted query is not a difference.
  assert.equal(pendingQuery("  kaiser  ", "kaiser"), false);
  assert.equal(pendingQuery("", ""), false);
  // Defensive: junk input must not look pending.
  assert.equal(pendingQuery(null, "kaiser"), false);
  assert.equal(pendingQuery(undefined, ""), false);
});

test("changing the sort applies the text that is in the box", async () => {
  const { nextRequest } = await import("../src/catalog-search.mjs");
  const state = { query: "rome", submitted: "kaiser", sort: "best", page: 2 };
  const { request, submitted } = nextRequest(state, { sort: "recent" });
  assert.deepEqual(request, { query: "rome", sort: "recent", page: 0 });
  assert.equal(submitted, "rome");
});

test("paging applies the text too, and keeps the page when nothing changed", async () => {
  const { nextRequest } = await import("../src/catalog-search.mjs");
  // Typed text + page change: the new query wins and the page resets.
  const typed = nextRequest(
    { query: "berlin", submitted: "kaiser", sort: "recent", page: 0 },
    { page: 1 },
  );
  assert.deepEqual(typed.request, { query: "berlin", sort: "recent", page: 0 });
  // No typed text: the page change is honoured for the applied query.
  const plain = nextRequest(
    { query: "kaiser", submitted: "kaiser", sort: "recent", page: 0 },
    { page: 3 },
  );
  assert.deepEqual(plain.request, { query: "kaiser", sort: "recent", page: 3 });
  assert.equal(plain.submitted, "kaiser");
});

test("submitting the box applies it and resets to the first page", async () => {
  const { nextRequest } = await import("../src/catalog-search.mjs");
  const { request, submitted } = nextRequest(
    { query: "  berlin  ", submitted: "kaiser", sort: "recent", page: 4 },
    {},
  );
  assert.deepEqual(request, { query: "berlin", sort: "recent", page: 0 });
  assert.equal(submitted, "berlin");
});

test("an untyped sort or page change leaves the applied query alone", async () => {
  const { nextRequest } = await import("../src/catalog-search.mjs");
  const sortOnly = nextRequest(
    { query: "kaiser", submitted: "kaiser", sort: "best", page: 1 },
    { sort: "recent" },
  );
  assert.deepEqual(sortOnly.request, {
    query: "kaiser",
    sort: "recent",
    page: 1,
  });
});
