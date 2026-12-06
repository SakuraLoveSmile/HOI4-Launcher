"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const load = async () => {
  const undo = await import("../src/app/undo.js");
  undo.resetUndo();
  return undo;
};

test("the newest three records are kept and the oldest falls off", async () => {
  const { pushUndo, listUndo } = await load();
  for (const label of ["a", "b", "c", "d"])
    pushUndo({ label, scope: "playset:p1", apply: async () => {} });
  assert.deepEqual(
    listUndo().map((item) => item.label),
    ["b", "c", "d"],
  );
});

test("a write to the scope immediately invalidates its records", async () => {
  const { pushUndo, recordWrite, listUndo } = await load();
  pushUndo({ label: "removed", scope: "playset:p1", apply: async () => {} });
  assert.equal(listUndo().length, 1);
  // A single switch or a reorder writes to the same playset and pushes no record.
  recordWrite("playset:p1");
  assert.equal(listUndo().length, 0);
});

test("a write to a different scope leaves the record alone", async () => {
  const { pushUndo, recordWrite, listUndo } = await load();
  pushUndo({ label: "removed", scope: "playset:p1", apply: async () => {} });
  recordWrite("dlc");
  assert.equal(listUndo().length, 1);
});

test("switching playsets clears the playset records but keeps playsets ones", async () => {
  const { pushUndo, clearPlaysetRecords, listUndo } = await load();
  pushUndo({ label: "removed", scope: "playset:p1", apply: async () => {} });
  pushUndo({ label: "deleted", scope: "playsets", apply: async () => {} });
  clearPlaysetRecords();
  assert.deepEqual(
    listUndo().map((item) => item.label),
    ["deleted"],
  );
});

test("undoing a record runs its apply and drops newer records", async () => {
  const { pushUndo, undoRecord, listUndo } = await load();
  const applied = [];
  const first = pushUndo({
    label: "first",
    scope: "playset:p1",
    apply: async () => applied.push("first"),
  });
  pushUndo({ label: "second", scope: "dlc", apply: async () => {} });
  const result = await undoRecord(first);
  assert.equal(result.ok, true);
  assert.deepEqual(applied, ["first"]);
  assert.deepEqual(listUndo(), []);
});

test("undo keeps older records from other scopes even when apply writes its own scope", async () => {
  const { pushUndo, recordWrite, undoRecord, listUndo } = await load();
  pushUndo({ label: "older-dlc", scope: "dlc", apply: async () => {} });
  const newer = pushUndo({
    label: "newer-playset",
    scope: "playset:p1",
    apply: async () => recordWrite("playset:p1"),
  });
  const result = await undoRecord(newer);
  assert.equal(result.ok, true);
  assert.deepEqual(
    listUndo().map((item) => item.label),
    ["older-dlc"],
  );
});

test("an active playset change clears playset records, including restores", async () => {
  const { pushUndo, syncActivePlayset, listUndo } = await load();
  syncActivePlayset("p1");
  pushUndo({ label: "playset-record", scope: "playset:p1", apply: async () => {} });
  pushUndo({ label: "switch-record", scope: "playsets", apply: async () => {} });
  syncActivePlayset("p1");
  assert.equal(listUndo().length, 2);
  syncActivePlayset("p2");
  assert.deepEqual(
    listUndo().map((item) => item.label),
    ["switch-record"],
  );
});

test("undoing a stale record refuses instead of restoring old state", async () => {
  const { pushUndo, recordWrite, undoRecord } = await load();
  const id = pushUndo({
    label: "removed",
    scope: "playset:p1",
    apply: async () => {},
  });
  recordWrite("playset:p1");
  // The write removed the record outright, so there is nothing left to undo.
  const result = await undoRecord(id);
  assert.equal(result.ok, false);
  assert.equal(result.reason, "missing");
});

test("a failing apply reports the reason and drops the record", async () => {
  const { pushUndo, undoRecord, listUndo } = await load();
  const id = pushUndo({
    label: "gone",
    scope: "playset:p1",
    apply: async () => {
      throw new Error("播放集已被删除");
    },
  });
  const result = await undoRecord(id);
  assert.equal(result.ok, false);
  assert.match(result.reason, /删除/);
  assert.equal(listUndo().length, 0);
});

test("Ctrl+Z refuses once anything has been written after the record", async () => {
  const { pushUndo, undoLatest, recordWrite } = await load();
  pushUndo({ label: "removed", scope: "playset:p1", apply: async () => {} });
  assert.equal((await undoLatest()).ok, true);
  pushUndo({ label: "again", scope: "playset:p1", apply: async () => {} });
  // A reorder is a write with no record of its own.
  recordWrite("playset:p1");
  const result = await undoLatest();
  assert.equal(result.ok, false);
  assert.equal(result.reason, "empty");
});

test("Ctrl+Z on an empty stack says so", async () => {
  const { undoLatest } = await load();
  const result = await undoLatest();
  assert.equal(result.ok, false);
  assert.equal(result.reason, "empty");
});

test("records expire after ten seconds", async () => {
  const { configureUndo, pushUndo, listUndo } = await load();
  const timers = [];
  configureUndo({
    schedule: (callback) => {
      timers.push(callback);
      return timers.length;
    },
    clearSchedule: () => {},
  });
  pushUndo({ label: "removed", scope: "playset:p1", apply: async () => {} });
  assert.equal(listUndo().length, 1);
  for (const fire of timers) fire();
  assert.equal(listUndo().length, 0);
  configureUndo({ schedule: setTimeout, clearSchedule: clearTimeout });
});
