// A self-rescheduling poll whose delay depends on whether anything is happening.
//
// Several screens tracked a background job with a fixed 0.7–1.5 s interval that
// ran forever. Idle measurement of the old storage-status poll cost 355 ms of
// main-process time per 30 s (~1.2% CPU) on every page just to confirm that
// nothing had changed — it re-runs a directory read on each tick.
//
// A job can only make progress while it is running, and nothing else in these
// panels changes behind the user's back, so the fast interval is only needed
// while a job is active or recovery is pending.
export function createPoller({ run, activeDelay, idleDelay, isActive }) {
  let timer = null;
  let alive = false;
  let running = false;
  async function tick() {
    timer = null;
    if (!alive) return;
    if (running) {
      schedule();
      return;
    }
    running = true;
    try {
      await run();
    } catch {
      /* A failed read must not stop the poll; the caller surfaces the error. */
    } finally {
      running = false;
    }
    schedule();
  }
  function schedule(delay) {
    if (!alive || timer !== null) return;
    timer = setTimeout(tick, delay ?? (isActive() ? activeDelay : idleDelay));
  }
  return {
    start() {
      if (alive) return;
      alive = true;
      // Read once immediately: opening a page must show its current state, not
      // wait for the first (slow) idle tick.
      schedule(0);
    },
    // Read again right now. An action the user just started changes what is being
    // watched, so waiting out the idle delay would hide its progress for seconds.
    kick() {
      if (!alive) return;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      schedule(0);
    },
    stop() {
      alive = false;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    },
  };
}
