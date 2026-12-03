// Suggested load order (roadmap-3 contract 6.5). Pure functions: the same input always
// produces the same order, and cycles in the declared references cannot loop.

import { categoryRank } from "./deps.mjs";

// Tarjan's strongly connected components over the "must load after" graph.
function stronglyConnected(ids, edges) {
  const index = new Map();
  const low = new Map();
  const onStack = new Set();
  const stack = [];
  const components = new Map();
  let counter = 0;

  const visit = (id) => {
    index.set(id, counter);
    low.set(id, counter);
    counter += 1;
    stack.push(id);
    onStack.add(id);
    for (const next of edges.get(id) || []) {
      if (!index.has(next)) {
        visit(next);
        low.set(id, Math.min(low.get(id), low.get(next)));
      } else if (onStack.has(next)) {
        low.set(id, Math.min(low.get(id), index.get(next)));
      }
    }
    if (low.get(id) === index.get(id)) {
      const component = [];
      let member;
      do {
        member = stack.pop();
        onStack.delete(member);
        components.set(member, component.length);
        component.push(member);
      } while (member !== id);
      for (const item of component) components.set(item, component);
    }
  };

  for (const id of ids) if (!index.has(id)) visit(id);
  return components;
}

// "Fix" mode: repeatedly move the first member that sits before one of its references
// to just after the last of them. Mutual references (cycles) keep their own edges out
// of the comparison so the loop always terminates.
export function fixOrder(order, references) {
  const ids = [...order];
  const edges = new Map(
    ids.map((id) => [id, (references.get(id) || []).filter((ref) => ref !== id)]),
  );
  const component = stronglyConnected(ids, edges);
  const position = () => new Map(ids.map((id, index) => [id, index]));

  const limit = ids.length * ids.length + ids.length;
  for (let step = 0; step < limit; step += 1) {
    const where = position();
    let moved = false;
    for (const id of ids) {
      const targets = (references.get(id) || []).filter((ref) => {
        if (!where.has(ref)) return false;
        // Ignore edges inside a cycle: they would ask for two opposite moves.
        const mine = component.get(id);
        return !(Array.isArray(mine) && mine.includes(ref) && mine.includes(id));
      });
      if (!targets.length) continue;
      const latest = targets.reduce(
        (best, ref) => Math.max(best, where.get(ref)),
        -1,
      );
      if (latest < where.get(id)) continue;
      const without = ids.filter((item) => item !== id);
      const anchor = without.indexOf(
        targets.reduce((best, ref) =>
          without.indexOf(ref) > without.indexOf(best) ? ref : best,
        ),
      );
      without.splice(anchor + 1, 0, id);
      ids.length = 0;
      ids.push(...without);
      moved = true;
      break;
    }
    if (!moved) break;
  }
  return ids;
}

export function suggestOrder({ members, references, mode = "fix" }) {
  const order = members.map((mod) => mod.id);
  const edges = new Map(order.map((id) => [id, references.get(id) || []]));
  const base =
    mode === "sort"
      ? [...order].sort((a, b) => {
          const left = members.find((mod) => mod.id === a);
          const right = members.find((mod) => mod.id === b);
          return (
            categoryRank(left?.category) - categoryRank(right?.category) ||
            order.indexOf(a) - order.indexOf(b)
          );
        })
      : order;
  const next =
    mode === "sort" ? fixOrder(base, edges) : fixOrder(order, edges);
  const before = new Map(order.map((id, index) => [id, index]));
  const after = new Map(next.map((id, index) => [id, index]));
  let moved = 0;
  for (const id of order) if (before.get(id) !== after.get(id)) moved += 1;
  return { order: next, moved };
}
