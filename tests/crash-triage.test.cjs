"use strict";

// Crash triage session (roadmap-3 contract 10.1/10.6): one session at a time, answers
// only with an exited test launch behind them, and the store survives a restart.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createCrashTriageService } = require("../electron/crash-triage.cjs");

async function fixture(t, { mods = 6 } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ironclad-triage-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const list = Array.from({ length: mods }, (_, index) => ({
    id: "workshop:" + index,
    enabled: true,
  }));
  const state = {
    instanceId: "default",
    playsetId: "mine",
    playsetName: "我的 1936",
    mods: list,
    references: new Map(),
    order: list.map((mod) => mod.id),
    disabledDlcIds: null,
    crash: { code: 3, durationMs: 90000 },
    modGroupsEnabled: list.length > 0,
  };
  const service = createCrashTriageService({
    storageDirectory: path.join(root, "triage"),
    context: async () => state,
  });
  return { root, state, service };
}

test("starting a session groups the enabled mods and records the crash", async (t) => {
  const { service } = await fixture(t);
  const session = await service.start({ playsetId: "mine" });
  assert.equal(session.status, "running");
  assert.equal(session.groups.length, 6);
  assert.equal(session.source.playsetName, "我的 1936");
  assert.deepEqual(session.source.crash, { code: 3, durationMs: 90000 });
  assert.equal((await service.state()).id, session.id);
});

test("a second session is refused while one is running", async (t) => {
  const { service } = await fixture(t);
  await service.start({ playsetId: "mine" });
  await assert.rejects(() => service.start({ playsetId: "mine" }), /进行中/);
});

test("an answer needs an exited test launch for that round", async (t) => {
  const { service } = await fixture(t);
  const session = await service.start({ playsetId: "mine" });
  await assert.rejects(
    () => service.answer({ round: 1, crashed: true }),
    /测试/,
  );
  await service.recordTest({
    triageId: session.id,
    round: 1,
    recordId: "record-1",
    exit: { status: "running", code: null },
  });
  await assert.rejects(
    () => service.answer({ round: 1, crashed: true }),
    /结束/,
  );
  await service.recordTest({
    triageId: session.id,
    round: 1,
    recordId: "record-1",
    exit: { status: "exited", code: 3 },
  });
  const answered = await service.answer({ round: 1, crashed: true });
  assert.equal(answered.history.length, 1);
});

test("the same round cannot be answered twice", async (t) => {
  const { service } = await fixture(t);
  const session = await service.start({ playsetId: "mine" });
  await service.recordTest({
    triageId: session.id,
    round: 1,
    recordId: "r1",
    exit: { status: "exited", code: 3 },
  });
  await service.answer({ round: 1, crashed: true });
  await assert.rejects(
    () => service.answer({ round: 1, crashed: true }),
    /答过/,
  );
});

test("answers walk to a found result and set the status", async (t) => {
  const { service } = await fixture(t, { mods: 2 });
  const session = await service.start({ playsetId: "mine" });
  await service.recordTest({
    triageId: session.id,
    round: 1,
    recordId: "r1",
    exit: { status: "exited", code: 3 },
  });
  const done = await service.answer({ round: 1, crashed: true });
  assert.equal(done.status, "found");
  assert.deepEqual(done.result, { kind: "found", groupId: "group-0" });
});

test("stepping back re-opens the last round", async (t) => {
  const { service } = await fixture(t, { mods: 2 });
  const session = await service.start({ playsetId: "mine" });
  await service.recordTest({
    triageId: session.id,
    round: 1,
    recordId: "r1",
    exit: { status: "exited", code: 3 },
  });
  await service.answer({ round: 1, crashed: true });
  const back = await service.stepBack();
  assert.equal(back.status, "running");
  assert.equal(back.history.length, 0);
  assert.equal(back.result, null);
});

test("ending clears the session and restore brings it back", async (t) => {
  const { service } = await fixture(t);
  const session = await service.start({ playsetId: "mine" });
  const { previous } = await service.end();
  assert.equal(await service.state(), null);
  const restored = await service.restore(previous);
  assert.equal(restored.id, session.id);
  assert.equal((await service.state()).id, session.id);
});

test("restore only accepts the most recent end or restart", async (t) => {
  const { service } = await fixture(t);
  await service.start({ playsetId: "mine" });
  const first = (await service.end()).previous;
  const second = await service.start({ playsetId: "mine" });
  const latest = (await service.end()).previous;
  await assert.rejects(() => service.restore(first), /最近一次/);
  assert.equal((await service.restore(latest)).id, second.id);
});

test("restart keeps the source and clears the answers", async (t) => {
  const { service } = await fixture(t, { mods: 2 });
  const session = await service.start({ playsetId: "mine" });
  await service.recordTest({
    triageId: session.id,
    round: 1,
    recordId: "r1",
    exit: { status: "exited", code: 0 },
  });
  await service.answer({ round: 1, crashed: false });
  const { session: fresh, previous } = await service.restart();
  assert.equal(fresh.history.length, 0);
  assert.equal(fresh.source.playsetId, previous.source.playsetId);
  assert.equal(previous.history.length, 1);
});

test("a stored session is resumed by a new service instance", async (t) => {
  const { root, service } = await fixture(t);
  const session = await service.start({ playsetId: "mine" });
  const reopened = createCrashTriageService({
    storageDirectory: path.join(root, "triage"),
    context: async () => ({ mods: [], references: new Map(), order: [] }),
  });
  assert.equal((await reopened.state()).id, session.id);
});
