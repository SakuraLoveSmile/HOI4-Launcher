"use strict";

// Triage rounds (roadmap-3 contract 10.3). The table in the spec fixes the worst-case
// round counts; the answer sequences below are the three the spec asks to cover.

const test = require("node:test");
const assert = require("node:assert/strict");

const load = () => import("../src/features/triage/triage.mjs");

const session = (count, extra = {}) => ({
  id: "triage",
  status: "running",
  groups: Array.from({ length: count }, (_, index) => ({
    id: "group-" + index,
    modIds: ["workshop:" + index],
  })),
  history: [],
  pinnedModIds: [],
  baseRound: false,
  ...extra,
});

test("the worst-case round table matches the contract", async () => {
  const { worstRounds } = await load();
  assert.equal(worstRounds(1), 1);
  assert.equal(worstRounds(2), 2);
  assert.equal(worstRounds(3), 3);
  assert.equal(worstRounds(6), 4);
  assert.equal(worstRounds(11), 5);
  assert.equal(worstRounds(100), 8);
});

test("a single group goes straight to its confirmation round", async () => {
  const { deriveTriage } = await load();
  const derived = deriveTriage(session(1));
  assert.equal(derived.isConfirm, true);
  assert.deepEqual(derived.test, ["group-0"]);
  assert.equal(derived.maxRemaining, 1);
});

test("six groups split in half and count down", async () => {
  const { deriveTriage } = await load();
  const first = deriveTriage(session(6));
  assert.equal(first.round, 1);
  assert.equal(first.test.length, 3);
  assert.equal(first.wait.length, 3);
  const second = deriveTriage({
    ...session(6),
    history: [{ crashed: true }],
  });
  assert.equal(second.round, 2);
  assert.equal(second.test.length, 2);
  assert.equal(second.maxRemaining, 3);
});

test("crashing a group that was tested alone confirms it immediately", async () => {
  const { deriveTriage } = await load();
  // Two groups: round 1 enables the first one only.
  const first = deriveTriage(session(2));
  assert.deepEqual(first.test, ["group-0"]);
  const done = deriveTriage({ ...session(2), history: [{ crashed: true }] });
  assert.deepEqual(done.done, { kind: "found", groupId: "group-0" });
  assert.equal(done.round, 1);
});

test("the confirmation round decides found vs not-found", async () => {
  const { deriveTriage } = await load();
  // Round 1 (two groups) says "no crash": the suspect is the second group, alone.
  const confirm = deriveTriage({ ...session(2), history: [{ crashed: false }] });
  assert.equal(confirm.isConfirm, true);
  assert.deepEqual(confirm.test, ["group-1"]);
  assert.deepEqual(
    deriveTriage({ ...session(2), history: [{ crashed: false }, { crashed: true }] })
      .done,
    { kind: "found", groupId: "group-1" },
  );
  assert.deepEqual(
    deriveTriage({
      ...session(2),
      history: [{ crashed: false }, { crashed: false }],
    }).done,
    { kind: "not-found", groupId: "group-1" },
  );
});

test("eliminated groups remember the round that dropped them", async () => {
  const { deriveTriage } = await load();
  const derived = deriveTriage({ ...session(4), history: [{ crashed: true }] });
  assert.deepEqual(derived.eliminatedAt, { "group-2": 1, "group-3": 1 });
  assert.deepEqual(derived.suspects, ["group-0", "group-1"]);
});

test("an always-crashing sequence walks to the first group", async () => {
  const { deriveTriage } = await load();
  let state = session(100);
  const answers = [];
  for (let step = 0; step < 12; step += 1) {
    const derived = deriveTriage(state);
    if (derived.done) {
      assert.deepEqual(derived.done, { kind: "found", groupId: "group-0" });
      break;
    }
    answers.push(derived.round);
    state = { ...state, history: [...state.history, { crashed: true }] };
  }
  // F(100) = 8 rounds is the worst case the table promises.
  assert.ok(answers.length <= 8, "took " + answers.length + " rounds");
});

test("an always-fine sequence ends in not-found", async () => {
  const { deriveTriage } = await load();
  let state = session(6);
  for (let step = 0; step < 10; step += 1) {
    const derived = deriveTriage(state);
    if (derived.done) {
      assert.equal(derived.done.kind, "not-found");
      return;
    }
    state = { ...state, history: [...state.history, { crashed: false }] };
  }
  assert.fail("never settled");
});

test("an alternating sequence still settles within the worst case", async () => {
  const { deriveTriage } = await load();
  let state = session(11);
  for (let step = 0; step < 20; step += 1) {
    const derived = deriveTriage(state);
    if (derived.done) {
      assert.ok(["found", "not-found"].includes(derived.done.kind));
      return;
    }
    assert.ok(step + 1 <= worstCaseFor(11));
    state = {
      ...state,
      history: [...state.history, { crashed: step % 2 === 0 }],
    };
  }
  assert.fail("never settled");
});

const worstCaseFor = (count) => {
  if (count === 1) return 1;
  const first = Math.ceil(count / 2);
  return 1 + Math.max(first === 1 ? 0 : worstCaseFor(first), worstCaseFor(count - first));
};

test("a within-group session starts by enabling only the pinned mods", async () => {
  const { deriveTriage } = await load();
  const base = session(2, {
    baseRound: true,
    pinnedModIds: ["workshop:9"],
  });
  const derived = deriveTriage(base);
  assert.equal(derived.isBaseRound, true);
  assert.deepEqual(derived.test, []);
  assert.deepEqual(derived.wait, ["group-0", "group-1"]);
  assert.deepEqual(
    deriveTriage({ ...base, history: [{ crashed: true }] }).done,
    { kind: "found", groupId: null },
  );
  const after = deriveTriage({ ...base, history: [{ crashed: false }] });
  assert.equal(after.isBaseRound, false);
  assert.equal(after.round, 2);
  assert.equal(after.test.length, 1);
});

test("groups are merged through declared references only between enabled mods", async () => {
  const { groupMods } = await load();
  const mods = [
    { id: "a", enabled: true },
    { id: "b", enabled: true },
    { id: "c", enabled: true },
    { id: "d", enabled: false },
  ];
  const references = new Map([
    ["a", ["b"]],
    ["c", ["d"]],
  ]);
  const groups = groupMods({ mods, references });
  assert.deepEqual(
    groups.map((group) => group.modIds),
    [["a", "b"], ["c"]],
  );
});

test("a round's mods keep the original load order", async () => {
  const { deriveTriage, roundModIds } = await load();
  const state = session(2, {
    order: ["workshop:1", "workshop:0"],
    groups: [
      { id: "group-0", modIds: ["workshop:0"] },
      { id: "group-1", modIds: ["workshop:1"] },
    ],
  });
  const derived = deriveTriage(state);
  assert.deepEqual(roundModIds(state, derived), ["workshop:0"]);
});
