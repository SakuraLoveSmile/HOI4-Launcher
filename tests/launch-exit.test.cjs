"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

// A game that dies right after launch used to be invisible: the exit code was
// recorded in the main process and nothing read it. These tests fix the mapping
// from that number to something a person can act on.
test("the codes a crashed HOI4 actually produces are named", async () => {
  const { launchFailure } = await import("../src/launch-exit.mjs");
  // 0xC0000005 — the access violation HOI4 most often dies with, as Windows reports
  // it (unsigned) and as Node can hand it back (signed).
  assert.equal(launchFailure(3221225477).key, "access-violation");
  assert.equal(launchFailure(-1073741819).key, "access-violation");
  assert.equal(launchFailure(3221225477).hex, "0xC0000005");
  assert.equal(launchFailure(3221225477).crashed, true);
  assert.equal(launchFailure(0xc0000135).key, "missing-dll");
  assert.equal(launchFailure(0xc0000142).key, "dll-init-failed");
  assert.equal(launchFailure(0xc00000fd).key, "stack-overflow");
  // An unnamed NTSTATUS is still recognisably a crash, not a clean exit.
  assert.equal(launchFailure(0xc0000999).key, "crashed");
  assert.equal(launchFailure(0xc0000999).crashed, true);
});

test("a clean exit and a missing report are not failures", async () => {
  const { launchFailure } = await import("../src/launch-exit.mjs");
  assert.equal(launchFailure(0), null);
  assert.equal(launchFailure(null), null);
  assert.equal(launchFailure(undefined), null);
  assert.equal(launchFailure(Number.NaN), null);
  assert.equal(launchFailure("1"), null);
});

test("an ordinary non-zero exit is reported without calling it a crash", async () => {
  const { launchFailure } = await import("../src/launch-exit.mjs");
  const result = launchFailure(1);
  assert.equal(result.crashed, false);
  assert.equal(result.key, "exited");
  assert.equal(result.hex, "0x00000001");
});
