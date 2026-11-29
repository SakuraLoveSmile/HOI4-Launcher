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
