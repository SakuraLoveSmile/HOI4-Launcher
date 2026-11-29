"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

// A background poll must (a) run while something is happening, (b) fall back to a
// slow tick when nothing is, and (c) never leave a timer behind. The third one is
// the dangerous case: a leaked poll keeps the process awake and keeps re-rendering
// a page the user has already left.
test("the poller runs fast while active and slow while idle", async () => {
  const { createPoller } = await import("../src/polling.mjs");
  let active = true;
  let runs = 0;
  const poller = createPoller({
    run: async () => {
      runs += 1;
    },
    activeDelay: 20,
    idleDelay: 200,
    isActive: () => active,
  });
  poller.start();
  await new Promise((resolve) => setTimeout(resolve, 230));
  const fastRuns = runs;
  assert.ok(fastRuns >= 5, `active poll should tick often, saw ${fastRuns}`);
  active = false;
  await new Promise((resolve) => setTimeout(resolve, 260));
  const slowRuns = runs - fastRuns;
  assert.ok(
    slowRuns >= 1 && slowRuns <= 3,
    `idle poll should back off, saw ${slowRuns} ticks`,
  );
  poller.stop();
});

test("stop() ends every pending timer", async () => {
  const { createPoller } = await import("../src/polling.mjs");
  let runs = 0;
  const poller = createPoller({
    run: async () => {
      runs += 1;
    },
    activeDelay: 10,
    idleDelay: 10,
    isActive: () => true,
  });
  poller.start();
  await new Promise((resolve) => setTimeout(resolve, 45));
  poller.stop();
  const after = runs;
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(runs, after, "no tick may run after stop()");
});

test("a failing read does not stop the poll", async () => {
  const { createPoller } = await import("../src/polling.mjs");
  let attempts = 0;
  const poller = createPoller({
    run: async () => {
      attempts += 1;
      throw new Error("temporary");
    },
    activeDelay: 10,
    idleDelay: 10,
    isActive: () => true,
  });
  poller.start();
  await new Promise((resolve) => setTimeout(resolve, 60));
  poller.stop();
  assert.ok(attempts >= 3, `expected retries, saw ${attempts}`);
});

test("kick() runs immediately, and overlapping ticks do not stack", async () => {
  const { createPoller } = await import("../src/polling.mjs");
  let runs = 0;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const poller = createPoller({
    run: async () => {
      runs += 1;
      if (runs === 1) await gate;
    },
    activeDelay: 5,
    idleDelay: 5,
    isActive: () => true,
  });
  poller.start();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(runs, 1, "a slow read must not overlap itself");
  release();
  poller.kick();
  await new Promise((resolve) => setTimeout(resolve, 25));
  poller.stop();
  assert.ok(
    runs >= 2,
    "kick must produce another read once the first finished",
  );
});
