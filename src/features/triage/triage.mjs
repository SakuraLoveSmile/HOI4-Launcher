// Crash triage rounds (roadmap-3 contract 10.3). Pure: the renderer and the main
// process both derive the round from the stored session, so a resumed launcher and a
// live one cannot disagree.

export const SCHEMA_VERSION = 1;

// Worst remaining rounds, including the round being asked about (contract 10.3.4).
// A single suspect that has not been tested on its own still needs its confirmation
// round, which is why F(1) = 1 rather than 0.
export function worstRounds(count) {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  const first = Math.ceil(count / 2);
  const rest = count - first;
  return 1 + Math.max(first === 1 ? 0 : worstRounds(first), worstRounds(rest));
}

const split = (alive) => {
  const first = Math.ceil(alive.length / 2);
  return { test: alive.slice(0, first), wait: alive.slice(first) };
};

/**
 * Derives the current round from a session without mutating it.
 * @returns {{suspects: string[], test: string[], wait: string[], isConfirm: boolean,
 *   isBaseRound: boolean, round: number, maxRemaining: number, done: null | {kind: string, groupId: string|null},
 *   eliminatedAt: Record<string, number>, records: object[]}}
 */
export function deriveTriage(session) {
  const groups = session?.groups || [];
  const history = session?.history || [];
  const baseRound = Boolean(session?.baseRound);
  let alive = groups.map((group) => group.id);
  const eliminatedAt = {};
  let done = null;
  const records = [];

  for (let index = 0; index < history.length; index += 1) {
    const round = index + 1;
    const crashed = Boolean(history[index].crashed);
    // The first round of a within-group session enables only the pinned mods.
    if (baseRound && index === 0) {
      records.push({
        round,
        crashed,
        kind: "base",
        test: [...(session.pinnedModIds || [])],
        wait: [...alive],
        from: alive.length,
        to: crashed ? 0 : alive.length,
      });
      if (crashed) {
        done = { kind: "found", groupId: null };
        break;
      }
      continue;
    }
    if (alive.length === 1) {
      // Confirmation round: one group enabled on its own.
      done = crashed
        ? { kind: "found", groupId: alive[0] }
        : { kind: "not-found", groupId: alive[0] };
      records.push({
        round,
        crashed,
        kind: "confirm",
        test: [alive[0]],
        wait: [],
        from: 1,
        to: 1,
        groupId: alive[0],
      });
      break;
    }
    const { test, wait } = split(alive);
    if (crashed) {
      for (const id of wait) eliminatedAt[id] = round;
      alive = test;
    } else {
      for (const id of test) eliminatedAt[id] = round;
      alive = wait;
    }
    records.push({
      round,
      crashed,
      kind: "split",
      test: [...test],
      wait: [...wait],
      from: test.length + wait.length,
      to: alive.length,
    });
    // A group that was just tested on its own and crashed is already confirmed.
    if (alive.length === 1 && test.length === 1 && crashed)
      done = { kind: "found", groupId: alive[0] };
    if (done) break;
  }

  const round = done ? history.length : history.length + 1;
  if (done)
    return {
      suspects: alive,
      test: [],
      wait: [],
      isConfirm: false,
      isBaseRound: false,
      round,
      maxRemaining: 0,
      done,
      eliminatedAt,
      records,
    };

  const isBaseRound = baseRound && history.length === 0;
  if (isBaseRound)
    return {
      suspects: alive,
      test: [],
      wait: [...alive],
      isConfirm: false,
      isBaseRound: true,
      round,
      maxRemaining: worstRounds(alive.length),
      done: null,
      eliminatedAt,
      records,
    };

  if (alive.length === 1)
    return {
      suspects: alive,
      test: [alive[0]],
      wait: [],
      isConfirm: true,
      isBaseRound: false,
      round,
      maxRemaining: worstRounds(1),
      done: null,
      eliminatedAt,
      records,
    };

  const { test, wait } = split(alive);
  return {
    suspects: alive,
    test,
    wait,
    isConfirm: false,
    isBaseRound: false,
    round,
    maxRemaining: worstRounds(alive.length),
    done: null,
    eliminatedAt,
    records,
  };
}

// The mods a round enables, in the original playset's load order (contract 10.3.5).
export function roundModIds(session, derived) {
  const byId = new Map((session?.groups || []).map((group) => [group.id, group]));
  const pinned = session?.pinnedModIds || [];
  const enabled = [];
  for (const id of derived.test) {
    const group = byId.get(id);
    if (group) enabled.push(...group.modIds);
  }
  const order = session?.order || [];
  const all = [...pinned, ...enabled];
  if (!order.length) return all;
  return order.filter((id) => all.includes(id));
}

// Groups connected through declared references (contract 10.2). Edges whose ends are
// not both enabled members are ignored, exactly like the dependency view.
export function groupMods({ mods, references }) {
  const enabled = mods.filter((mod) => mod.enabled);
  const byId = new Map(enabled.map((mod) => [mod.id, mod]));
  const parent = new Map(enabled.map((mod) => [mod.id, mod.id]));
  const find = (id) => {
    let current = id;
    while (parent.get(current) !== current) current = parent.get(current);
    return current;
  };
  const union = (a, b) => {
    const left = find(a);
    const right = find(b);
    if (left !== right) parent.set(right, left);
  };
  for (const mod of enabled) {
    for (const reference of references.get(mod.id) || []) {
      if (byId.has(reference)) union(mod.id, reference);
    }
  }
  const buckets = new Map();
  for (const mod of enabled) {
    const root = find(mod.id);
    if (!buckets.has(root)) buckets.set(root, []);
    buckets.get(root).push(mod.id);
  }
  const position = new Map(mods.map((mod, index) => [mod.id, index]));
  const groups = [...buckets.values()].map((modIds, index) => ({
    id: "group-" + index,
    modIds: [...modIds].sort((a, b) => position.get(a) - position.get(b)),
  }));
  return groups.sort(
    (a, b) => position.get(a.modIds[0]) - position.get(b.modIds[0]),
  );
}
