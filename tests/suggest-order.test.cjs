"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const load = () => import("../src/features/deps/suggest-order.mjs");
const mod = (id, category = "mechanics") => ({ id, category });

test("fix mode moves a member behind the reference it has to follow", async () => {
  const { suggestOrder } = await load();
  const members = [mod("alpha"), mod("beta")];
  const references = new Map([["alpha", ["beta"]]]);
  const result = suggestOrder({ members, references, mode: "fix" });
  assert.deepEqual(result.order, ["beta", "alpha"]);
  assert.equal(result.moved, 2);
});

test("a member follows the last of several references", async () => {
  const { suggestOrder } = await load();
  const members = [mod("alpha"), mod("beta"), mod("gamma")];
  const references = new Map([["alpha", ["beta", "gamma"]]]);
  const result = suggestOrder({ members, references, mode: "fix" });
  assert.deepEqual(result.order, ["beta", "gamma", "alpha"]);
});

test("mutual references settle without looping", async () => {
  const { suggestOrder } = await load();
  const members = [mod("a"), mod("b")];
  const references = new Map([
    ["a", ["b"]],
    ["b", ["a"]],
  ]);
  const result = suggestOrder({ members, references, mode: "fix" });
  assert.deepEqual(result.order, ["a", "b"]);
  assert.equal(result.moved, 0);
});

test("a self reference is ignored", async () => {
  const { suggestOrder } = await load();
  const members = [mod("a"), mod("b")];
  const references = new Map([["b", ["b"]]]);
  const result = suggestOrder({ members, references, mode: "fix" });
  assert.deepEqual(result.order, ["a", "b"]);
  assert.equal(result.moved, 0);
});

test("a reference that is not a member is ignored", async () => {
  const { suggestOrder } = await load();
  const members = [mod("a"), mod("b")];
  const references = new Map([["b", ["missing"]]]);
  const result = suggestOrder({ members, references, mode: "fix" });
  assert.deepEqual(result.order, ["a", "b"]);
  assert.equal(result.moved, 0);
});

test("sort mode orders by category, keeps the original order inside a category, then fixes", async () => {
  const { suggestOrder } = await load();
  const members = [
    mod("ui-1", "interface"),
    mod("tc-1", "total-conversion"),
    mod("tr-1", "translation"),
    mod("mech-1", "mechanics"),
    mod("ui-2", "interface"),
  ];
  const references = new Map();
  const result = suggestOrder({ members, references, mode: "sort" });
  assert.deepEqual(result.order, [
    "tc-1",
    "mech-1",
    "tr-1",
    "ui-1",
    "ui-2",
  ]);
  // tc-1, mech-1 and ui-1 change position; tr-1 and ui-2 stay where they were.
  assert.equal(result.moved, 3);
});

test("sort mode still enforces references", async () => {
  const { suggestOrder } = await load();
  const members = [mod("tr-1", "translation"), mod("tc-1", "total-conversion")];
  // The translation mod wants to load after the total conversion mod.
  const references = new Map([["tr-1", ["tc-1"]]]);
  const result = suggestOrder({ members, references, mode: "sort" });
  assert.deepEqual(result.order, ["tc-1", "tr-1"]);
});

test("an order that already matches reports no movement", async () => {
  const { suggestOrder } = await load();
  const members = [mod("beta"), mod("alpha")];
  const references = new Map([["alpha", ["beta"]]]);
  const result = suggestOrder({ members, references, mode: "fix" });
  assert.deepEqual(result.order, ["beta", "alpha"]);
  assert.equal(result.moved, 0);
});
