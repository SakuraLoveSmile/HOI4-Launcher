"use strict";

// Crash triage session store (roadmap-3 contract 10.1/10.6). One session at a time,
// stored next to the other launcher data; the round itself is always derived from the
// stored session, never cached, so a restart in the middle resumes exactly.

const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const MAX_SESSION = 2 * 1024 ** 2;
let triageModule = null;
const loadTriage = () => {
  if (!triageModule)
    triageModule = import("../src/features/triage/triage.mjs");
  return triageModule;
};

async function atomicWrite(target, text) {
  const temporary = target + "." + randomUUID().slice(0, 8) + ".tmp";
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(temporary, text, "utf8");
  await fs.rename(temporary, target);
}

function createCrashTriageService({
  storageDirectory,
  context,
  now = () => new Date().toISOString(),
} = {}) {
  const file = path.join(path.resolve(storageDirectory), "session.json");
  let queue = Promise.resolve();
  // The most recent restart/end result; restore only accepts this one (10.6).
  let undoable = null;

  const serial = (fn) => {
    const task = queue.then(fn);
    queue = task.catch(() => {});
    return task;
  };

  async function read() {
    try {
      const text = await fs.readFile(file, "utf8");
      if (text.length > MAX_SESSION) return null;
      const session = JSON.parse(text);
      return session && session.schemaVersion === 1 ? session : null;
    } catch {
      return null;
    }
  }

  async function write(session) {
    session.updatedAt = now();
    await atomicWrite(file, JSON.stringify(session, null, 2) + "\n");
    return session;
  }

  async function clear() {
    await fs.rm(file, { force: true });
  }

  // Builds a session without touching the stored one: start() guards it and restart()
  // deliberately replaces a running session with a fresh one.
  async function createSession(input = {}) {
    const { groupMods } = await loadTriage();
    return input.withinGroup
      ? startWithin(input.withinGroup)
      : startFresh(input);

  

    async function startFresh(value) {
      const ctx = await context(value.playsetId);
      if (!ctx.modGroupsEnabled)
        throw new Error("当前播放集没有启用的模组，无法开始排查。");
      return {
        schemaVersion: 1,
        id: randomUUID(),
        status: "running",
        instanceId: ctx.instanceId,
        source: {
          playsetId: ctx.playsetId,
          playsetName: ctx.playsetName,
          fromRecordId: value.fromRecordId ?? null,
          crash: ctx.crash ?? null,
        },
        disabledDlcIds: ctx.disabledDlcIds ?? null,
        groups: groupMods({ mods: ctx.mods, references: ctx.references }),
        pinnedModIds: [],
        baseRound: false,
        parent: null,
        order: ctx.order,
        history: [],
        tests: [],
        result: null,
        createdAt: now(),
        updatedAt: now(),
      };
    }

    async function startWithin(value) {
      const parentSession = await read();
      if (!parentSession || parentSession.id !== value.triageId)
        throw new Error("找不到要接着排查的会话。");
      const group = (parentSession.groups || []).find(
        (item) => item.id === value.groupId,
      );
      if (!group) throw new Error("找不到这一组嫌疑。");
      const referenced = new Set();
      const ctx = await context(parentSession.source.playsetId);
      for (const id of group.modIds) {
        for (const reference of ctx.references.get(id) || [])
          if (group.modIds.includes(reference)) referenced.add(reference);
      }
      if (!referenced.size)
        throw new Error("这一组里没有互相参考的模组，没法继续缩小范围。");
      const pinnedModIds = group.modIds.filter((id) => referenced.has(id));
      const suspects = group.modIds.filter((id) => !referenced.has(id));
      const suspectSet = new Set(suspects);
      const groups = groupMods({
        mods: ctx.mods.filter((mod) => suspectSet.has(mod.id)),
        references: ctx.references,
      }).map((item, index) => ({ ...item, id: "sub-" + index }));
      return {
        schemaVersion: 1,
        id: randomUUID(),
        status: "running",
        instanceId: ctx.instanceId,
        source: parentSession.source,
        disabledDlcIds: parentSession.disabledDlcIds ?? null,
        groups,
        pinnedModIds,
        baseRound: true,
        parent: { triageId: parentSession.id, groupId: value.groupId },
        order: ctx.order,
        history: [],
        tests: [],
        result: null,
        createdAt: now(),
        updatedAt: now(),
      };
    }
  }

  // start() refuses while a session is running; restart() replaces it deliberately.
  async function start(input = {}) {
    const existing = await read();
    if (existing?.status === "running")
      throw new Error("已经有进行中的排查，请先结束它。");
    return write(await createSession(input));
  }

  async function answer(input = {}) {
    const session = await read();
    if (!session || session.status !== "running")
      throw new Error("没有进行中的排查。");
    const { deriveTriage } = await loadTriage();
    const derived = deriveTriage(session);
    if (input.round !== derived.round)
      throw new Error("这一轮已经答过了。");
    const test = (session.tests || []).find(
      (item) => item.round === derived.round,
    );
    if (!test || !test.exit || test.exit.status === "running")
      throw new Error("这一轮还没有结束的测试启动。");
    session.history = [...(session.history || []), { crashed: Boolean(input.crashed) }];
    const next = deriveTriage(session);
    if (next.done) {
      session.status = next.done.kind;
      session.result = next.done;
    }
    return write(session);
  }

  async function stepBack() {
    const session = await read();
    if (!session) throw new Error("没有排查会话。");
    if (!(session.history || []).length) throw new Error("还没有可以退回的轮次。");
    session.history = session.history.slice(0, -1);
    session.status = "running";
    session.result = null;
    return write(session);
  }

  async function restart() {
    const previous = await read();
    if (!previous) throw new Error("没有排查会话。");
    const session = await write(
      await createSession({
        playsetId: previous.source?.playsetId,
        fromRecordId: previous.source?.fromRecordId ?? undefined,
      }),
    );
    undoable = { session: previous, digest: digestOf(previous) };
    return { session, previous };
  }

  async function end() {
    const previous = await read();
    if (!previous) throw new Error("没有排查会话。");
    await clear();
    undoable = { session: previous, digest: digestOf(previous) };
    return { previous };
  }

  async function restore(candidate) {
    if (!undoable) throw new Error("没有可以恢复的排查。");
    const digest = digestOf(candidate);
    if (digest !== undoable.digest)
      throw new Error("只能恢复最近一次结束或重开的排查。");
    await write(candidate);
    undoable = null;
    return candidate;
  }

  return {
    state: () => read(),
    start: (input) => serial(() => start(input)),
    answer: (input) => serial(() => answer(input)),
    stepBack: () => serial(() => stepBack()),
    restart: () => serial(() => restart()),
    end: () => serial(() => end()),
    restore: (candidate) => serial(() => restore(candidate)),
    // Called by the launcher when a test launch exits (contract 10.5).
    recordTest: (input) =>
      serial(async () => {
        const session = await read();
        if (!session || session.id !== input.triageId) return null;
        session.tests = [
          ...(session.tests || []).filter((item) => item.round !== input.round),
          { round: input.round, recordId: input.recordId, exit: input.exit },
        ];
        return write(session);
      }),
  };
}

function digestOf(session) {
  const { updatedAt, ...rest } = session || {};
  return require("node:crypto")
    .createHash("sha256")
    .update(JSON.stringify(rest))
    .digest("hex");
}

module.exports = { createCrashTriageService };
