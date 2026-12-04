"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

// Contract 13.1: the jump-list task navigates to 发现模组 with refreshSteam and the
// renderer consumes it once. The pure helper is what the App effect calls.
const load = async () => import("../src/app/navigation.js");

test("a jump-list refresh request is consumed and cleared exactly once", async () => {
  const { takeSteamRefresh } = await load();
  const params = { refreshSteam: true };
  const taken = takeSteamRefresh(params);
  assert.deepEqual(taken, { refresh: true, params: {} });
  assert.deepEqual(params, { refreshSteam: true }, "input is not mutated");
  assert.equal(takeSteamRefresh(taken.params), null, "a cleared request does nothing");
});

test("other navigation parameters survive while the flag is removed", async () => {
  const { takeSteamRefresh } = await load();
  assert.deepEqual(takeSteamRefresh({ refreshSteam: true, scrollTo: "top" }), {
    refresh: true,
    params: { scrollTo: "top" },
  });
});

test("only an explicit true asks for a refresh", async () => {
  const { takeSteamRefresh } = await load();
  for (const value of [undefined, null, {}, { refreshSteam: false }, { refreshSteam: "yes" }])
    assert.equal(takeSteamRefresh(value), null);
});
