// Reordering a playset is the one editing gesture people repeat: moving a mod from
// the middle to the top of a 398-member list is hundreds of presses. Measured in
// round 30, each press costs about 26 ms of save round trip, and everything is
// dropped while a save is in flight:
//
//   gap 120 ms, 20 presses → 5 positions moved (15 lost)
//   gap 400 ms, 20 presses → 14 positions moved (6 lost)
//
// Two causes, both silent:
//   1. `perform()` returns early while `lock.current` is set, so a press that lands
//      during a save does nothing and says nothing.
//   2. The handler closes over the render's `position`; two presses in the same tick
//      compute the same target index and the second is a no-op even if it runs.
//
// The fix is to make the gesture relative and to coalesce the writes: each press
// moves the mod by one from the *current* order, and consecutive presses collapse
// into one save that writes the newest order.
export function moveBy(order, id, delta) {
  const list = Array.isArray(order) ? order : [];
  const from = list.indexOf(id);
  if (from < 0 || !Number.isFinite(delta) || delta === 0) return list.slice();
  const to = Math.max(0, Math.min(list.length - 1, from + Math.trunc(delta)));
  if (to === from) return list.slice();
  const next = list.slice();
  next.splice(from, 1);
  next.splice(to, 0, id);
  return next;
}

export function moveTo(order, id, index) {
  const list = Array.isArray(order) ? order : [];
  const from = list.indexOf(id);
  if (from < 0) return list.slice();
  const to = Math.max(
    0,
    Math.min(
      list.length - 1,
      Number.isFinite(index) ? Math.trunc(index) : from,
    ),
  );
  if (to === from) return list.slice();
  const next = list.slice();
  next.splice(from, 1);
  next.splice(to, 0, id);
  return next;
}

export function sameOrder(a, b) {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length)
    return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

// Where a dragged member lands when it is dropped on another row. The pointer's half
// of the target decides before/after, so the insertion line the user sees and the
// resulting order cannot disagree. Returns the index `moveTo` expects (in the list
// after the dragged id is removed), or -1 when the drop is meaningless. A null target
// means "after the last member".
export function dropIndex(order, draggedId, targetId, after) {
  const list = Array.isArray(order) ? order : [];
  if (!list.includes(draggedId)) return -1;
  if (targetId === null || targetId === undefined) return list.length - 1;
  if (draggedId === targetId) return -1;
  const without = list.filter((id) => id !== draggedId);
  const base = without.indexOf(targetId);
  if (base < 0) return -1;
  return after ? base + 1 : base;
}

// The optimistic order is a *preview* of a write that may still be in flight; the
// saved playset is authoritative for which mods are members at all. Rendering the
// preview as-is made a mod removed during that window keep its row until the window
// was restarted. Merge instead: keep the preview's relative order for ids the saved
// playset still has, then append any member the preview has not seen yet.
export function mergeOrder(preview, saved) {
  const members = Array.isArray(saved) ? saved : [];
  const known = new Set(members);
  const seen = new Set();
  const merged = [];
  for (const id of Array.isArray(preview) ? preview : []) {
    if (!known.has(id) || seen.has(id)) continue;
    seen.add(id);
    merged.push(id);
  }
  for (const id of members) {
    if (seen.has(id)) continue;
    seen.add(id);
    merged.push(id);
  }
  return merged;
}

// Coalescing writer: `enqueue` keeps only the newest value, and the loop writes
// values until nothing new arrived. A burst of presses therefore costs one save,
// not one save per press — and none of them are dropped.
export function createOrderQueue(write) {
  if (typeof write !== "function") throw new TypeError("write required");
  let desired = null;
  let written = null;
  let running = false;
  let cancelled = false;
  let lastError = null;
  const listeners = new Set();

  const notify = (value) => {
    for (const listener of listeners) {
      try {
        listener(value);
      } catch {
        /* A subscriber must not break the writer. */
      }
    }
  };

  async function drain() {
    if (running) return;
    running = true;
    try {
      while (desired !== null && !cancelled) {
        const value = desired;
        desired = null;
        written = value;
        await write(value);
        notify(value);
      }
    } catch (error) {
      desired = null;
      lastError = error;
      notify(null);
    } finally {
      running = false;
    }
  }

  return {
    enqueue(value) {
      desired = value;
      return drain();
    },
    // Stop writing on unmount; an in-flight write finishes, the pending one is dropped.
    cancel() {
      cancelled = true;
      desired = null;
      listeners.clear();
    },
    // True while a write is running or another value is waiting.
    get busy() {
      return running || desired !== null;
    },
    get latest() {
      return written;
    },
    takeError() {
      const error = lastError;
      lastError = null;
      return error;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
