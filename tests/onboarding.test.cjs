"use strict";

// Onboarding snapshot (roadmap-3 contract 15.2): caps, counts and the shapes the
// wizard reads.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { buildSnapshot, MAX_SAVES } = require("../electron/onboarding.cjs");
const { discoverOtherInstalls } = require("../electron/game-discovery.cjs");

const state = {
  game: { found: true, directory: "C:/Games/HOI4", version: "1.19.4", source: "steam" },
  paths: { userData: "C:/Users/me/HOI4" },
  mods: [{}, {}, {}],
};

test("the snapshot mirrors the state the wizard needs", () => {
  const snapshot = buildSnapshot({
    state,
    steam: {
      connected: true,
      account: { name: "me", steamId: "76561198000000000" },
      items: [{}, {}],
      olderVersionCount: 1,
    },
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
  assert.equal(snapshot.steam.account, "me");
  assert.equal(snapshot.steam.subscribedCount, 2);
  assert.equal(snapshot.steam.olderVersionCount, 1);
  assert.equal(snapshot.official.found, true);
  assert.equal(snapshot.official.playsets[0].pdxCount, 1);
  assert.deepEqual(snapshot.otherInstalls, [{ directory: "D:/HOI4", version: "1.18" }]);
});

test("official playsets use the reader's sourceId as the import id", () => {
  const snapshot = buildSnapshot({
    state,
    official: {
      playsets: [
        {
          sourceId: "official-1",
          name: "官方预设",
          isActive: true,
          modIds: ["workshop:1"],
        },
      ],
    },
  });
  assert.equal(snapshot.official.playsets[0].id, "official-1");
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

test("other installations skip the current directory and existing instances and need hoi4.exe", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ironclad-discovery-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const library = (name) => path.join(root, name);
  const installation = (libraryRoot, name) =>
    path.join(libraryRoot, "steamapps", "common", name);
  const makeInstall = async (directory) => {
    await fs.mkdir(directory, { recursive: true });
    await fs.writeFile(path.join(directory, "hoi4.exe"), "fixture");
    return directory;
  };

  const currentRoot = library("current-library");
  const current = await makeInstall(
    installation(currentRoot, "Hearts of Iron IV"),
  );
  const oldRoot = library("old-library");
  const oldInstall = await makeInstall(
    installation(oldRoot, "Hearts of Iron IV - 1.14"),
  );
  await fs.mkdir(path.join(oldRoot, "steamapps"), { recursive: true });
  await fs.writeFile(
    path.join(oldRoot, "steamapps", "appmanifest_394360.acf"),
    '"AppState"\n{\n\t"installdir"\t\t"Hearts of Iron IV - 1.14"\n}\n',
  );
  const duplicateRoot = library("duplicate-library");
  const duplicate = await makeInstall(
    installation(duplicateRoot, "Hearts of Iron IV"),
  );
  const emptyRoot = library("empty-library");
  await fs.mkdir(installation(emptyRoot, "Hearts of Iron IV"), {
    recursive: true,
  });

  const result = await discoverOtherInstalls({
    roots: [currentRoot, oldRoot, duplicateRoot, emptyRoot, oldRoot],
    currentDirectory: current,
    instanceDirectories: [duplicate],
    readMetadata: async (directory) => ({ version: "1.14.10" }),
  });
  assert.deepEqual(result, [{ directory: oldInstall, version: "1.14.10" }]);
});

test("finishing imports the chosen playsets before binding the recent saves", async () => {
  const { importAndBindOnboarding } = await import(
    "../src/onboarding-finish.mjs"
  );
  const calls = [];
  const api = {
    importOfficialPlaysets: async (ids) => {
      calls.push(["import", ids]);
      return { state: { settings: {} }, importedCount: ids.length };
    },
    getCampaigns: async () => {
      calls.push(["campaigns"]);
      return { campaigns: [{ filename: "already.hoi4" }] };
    },
    bindCampaignFile: async (input) => {
      calls.push(["bind", input]);
      return { id: input.filename };
    },
  };
  const result = await importAndBindOnboarding({
    api,
    playsetIds: ["official-a", "official-b"],
    saves: [
      { filename: "first.hoi4" },
      { filename: "already.hoi4" },
      { filename: "third.hoi4" },
    ],
    bindSaves: true,
  });
  assert.deepEqual(calls[0], ["import", ["official-a", "official-b"]]);
  assert.equal(calls[1][0], "campaigns");
  assert.deepEqual(
    calls.filter(([name]) => name === "bind").map(([, input]) => input),
    [
      { filename: "first.hoi4", name: "first" },
      { filename: "third.hoi4", name: "third" },
    ],
  );
  assert.deepEqual(result.bound, ["first.hoi4", "third.hoi4"]);
});

test("a failed bind keeps the completed import and does not roll it back", async () => {
  const { importAndBindOnboarding } = await import(
    "../src/onboarding-finish.mjs"
  );
  const calls = [];
  const api = {
    importOfficialPlaysets: async (ids) => {
      calls.push("import");
      return { state: {}, importedCount: ids.length };
    },
    getCampaigns: async () => ({ campaigns: [] }),
    bindCampaignFile: async (input) => {
      calls.push(input.filename);
      if (input.filename === "second.hoi4") throw new Error("绑定失败");
    },
  };
  await assert.rejects(
    importAndBindOnboarding({
      api,
      playsetIds: ["official-a"],
      saves: [{ filename: "first.hoi4" }, { filename: "second.hoi4" }],
      bindSaves: true,
    }),
    /绑定失败/,
  );
  assert.deepEqual(calls, ["import", "first.hoi4", "second.hoi4"]);
});
