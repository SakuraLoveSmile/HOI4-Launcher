"use strict";

// Onboarding snapshot (roadmap-3 contract 15.2): caps, counts and the shapes the
// wizard reads.

const test = require("node:test");
const assert = require("node:assert/strict");
const { buildSnapshot, MAX_SAVES } = require("../electron/onboarding.cjs");

const state = {
  game: { found: true, directory: "C:/Games/HOI4", version: "1.19.4", source: "steam" },
  paths: { userData: "C:/Users/me/HOI4" },
  mods: [{}, {}, {}],
};

test("the snapshot mirrors the state the wizard needs", () => {
  const snapshot = buildSnapshot({
    state,
    steam: { connected: true, account: "me", items: [{}, {}], olderVersionCount: 1 },
    official: {
      playsets: [
        { id: "a", name: "甲", modIds: ["1", "2"], pdxCount: 1, lastUsedAt: "2026-12-01" },
      ],
    },
    saves: [
      { filename: "one.hoi4", modifiedAt: "2026-12-01T00:00:00Z" },
      { filename: "two.hoi4", modifiedAt: "2026-12-02T00:00:00Z" },
    ],
    otherInstalls: [{ directory: "D:/HOI4", version: "1.18" }],
  });
  assert.deepEqual(snapshot.game, {
    found: true,
    directory: "C:/Games/HOI4",
    version: "1.19.4",
    source: "steam",
  });
  assert.equal(snapshot.userData.saveCount, 2);
  assert.equal(snapshot.userData.descriptorCount, 3);
  assert.equal(snapshot.steam.subscribedCount, 2);
  assert.equal(snapshot.steam.olderVersionCount, 1);
  assert.equal(snapshot.official.found, true);
  assert.equal(snapshot.official.playsets[0].pdxCount, 1);
  assert.deepEqual(snapshot.otherInstalls, [{ directory: "D:/HOI4", version: "1.18" }]);
});

test("only the three most recent saves are returned", () => {
  const saves = Array.from({ length: 6 }, (_, index) => ({
    filename: index + ".hoi4",
    modifiedAt: new Date(Date.UTC(2026, 0, 1 + index)).toISOString(),
  })).reverse();
  const snapshot = buildSnapshot({ state, saves });
  assert.equal(snapshot.recentSaves.length, MAX_SAVES);
  assert.deepEqual(
    snapshot.recentSaves.map((item) => item.filename),
    ["5.hoi4", "4.hoi4", "3.hoi4"],
  );
});

test("a missing game and steam still produce a usable snapshot", () => {
  const snapshot = buildSnapshot({ state: { game: {}, paths: {} } });
  assert.equal(snapshot.game.found, false);
  assert.equal(snapshot.steam.connected, false);
  assert.equal(snapshot.official.found, false);
  assert.deepEqual(snapshot.recentSaves, []);
});
