"use strict";

// Workshop wait state (roadmap-3 contract 15.3, shell.md 3.1): only enabled Steam
// mods of the current playset that are downloading, queued or have an undownloaded
// update keep the launch button disabled; progress uses those entries' bytes.

const test = require("node:test");
const assert = require("node:assert/strict");

test("waiting counts only enabled Steam mods that still need updates", async () => {
  const { workshopWaitState } = await import("../src/workshop-wait.mjs");
  const items = [
    {
      id: "101",
      downloading: true,
      downloadedBytes: 30,
      totalBytes: 100,
    },
    { id: "102", pending: true, downloadedBytes: null, totalBytes: null },
    { id: "103", needsUpdate: true, downloadedBytes: 50, totalBytes: 100 },
    { id: "104", downloading: true, downloadedBytes: 10, totalBytes: 10 },
    { id: "105", installed: true },
  ];
  const state = workshopWaitState(
    ["workshop:101", "workshop:102", "workshop:103", "workshop:105", "local:x"],
    items,
  );
  assert.equal(state.waiting, true);
  assert.equal(state.count, 3);
  assert.deepEqual(
    state.items.map((item) => item.id),
    ["101", "102", "103"],
  );
  // 30 + 50 of 200 known bytes; the entry without byte counts contributes nothing.
  assert.equal(state.percent, 40);
});

test("no enabled update returns ready, and bytes clamp to the known total", async () => {
  const { workshopWaitState } = await import("../src/workshop-wait.mjs");
  assert.equal(
    workshopWaitState(["workshop:1"], [{ id: "2", downloading: true }]).waiting,
    false,
  );
  const state = workshopWaitState(
    ["workshop:1"],
    [{ id: "1", downloading: true, downloadedBytes: 120, totalBytes: 100 }],
  );
  assert.equal(state.count, 1);
  assert.equal(state.percent, 100);
  assert.equal(state.downloadedBytes, 100);
});

test("jump-list launches fail open without Steam state and respect the switch", async () => {
  const { jumpListWaitState } = await import("../src/workshop-wait.mjs");
  const playset = { modIds: ["workshop:101"] };
  const items = [
    { id: "101", downloading: true, downloadedBytes: 1, totalBytes: 2 },
  ];
  assert.equal(
    jumpListWaitState({ enabled: false, playset, steamState: { items } })
      .waiting,
    false,
  );
  assert.equal(jumpListWaitState({ playset, steamState: null }).waiting, false);
  assert.equal(
    jumpListWaitState({ playset, steamState: { connected: false, items: [] } })
      .waiting,
    false,
  );
  assert.equal(
    jumpListWaitState({ playset, steamState: { items } }).waiting,
    true,
  );
});

test("items served from the download library never wait for Steam", async () => {
  const { workshopWaitState, jumpListWaitState, libraryModIds } = await import(
    "../src/workshop-wait.mjs"
  );
  const items = [
    { id: "101", needsUpdate: true, downloadedBytes: 0, totalBytes: 100 },
    { id: "102", downloading: true, downloadedBytes: 10, totalBytes: 20 },
  ];
  const skip = libraryModIds([
    { id: "workshop:101", origin: "library" },
    { id: "workshop:102", source: "workshop" },
    { id: "local:x", origin: "library" },
    null,
  ]);
  assert.deepEqual(skip, ["workshop:101", "local:x"]);
  const state = workshopWaitState(["workshop:101", "workshop:102"], items, {
    skip,
  });
  assert.deepEqual(
    state.items.map((item) => item.id),
    ["102"],
  );
  assert.equal(state.percent, 50);
  assert.equal(
    jumpListWaitState({
      playset: { modIds: ["workshop:101"] },
      steamState: { items },
      skip: ["workshop:101"],
    }).waiting,
    false,
  );
});
