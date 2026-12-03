"use strict";

// "Continue with the configuration it had" (contract 7.3). The point of these tests is
// that an existing playset is never rewritten: either it already matches the recorded
// launch and is simply selected, or a new "当时的配置" playset is created next to it.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createCampaignService } = require("../electron/campaigns.cjs");

const mod = (id, name, extra = {}) => ({
  id,
  name,
  source: "workshop",
  remoteId: id.split(":")[1] || null,
  available: true,
  ...extra,
});

async function fixture(t, { recordsFor = async () => [], mods } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ironclad-continue-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const user = path.join(root, "user");
  const saves = path.join(user, "save games");
  const dir = path.join(root, "mods");
  await fs.mkdir(saves, { recursive: true });
  await fs.mkdir(dir);
  await fs.writeFile(path.join(saves, "China.hoi4"), 'HOI4txt\nplayer="CHI"\n');
  for (const name of ["a", "b", "c"]) {
    await fs.mkdir(path.join(dir, name), { recursive: true });
    await fs.writeFile(path.join(dir, name, "descriptor.mod"), "name=" + name);
  }
  const state = {
    settings: {
      activeGameInstanceId: "default",
      gameInstances: [{ id: "default", name: "默认版本" }],
      activePlaysetId: "a",
      playsets: [
        {
          id: "a",
          name: "战役组合",
          modIds: ["workshop:1"],
          modOrder: ["workshop:1"],
          modReferences: [],
          disabledDlcIds: null,
          unmappedDlcIds: [],
        },
      ],
      gameOptions: {},
      launchMode: "normal",
    },
    game: { found: true, version: "1.19.4", directory: root },
    paths: { userData: user },
    gameOptions: { values: {} },
    dlc: {
      items: [
        { id: "dlc1", installed: true, enabled: true },
        { id: "dlc2", installed: true, enabled: false },
      ],
      disabledIds: [],
    },
    mods: mods || [
      mod("workshop:1", "Alpha", {
        contentPath: path.join(dir, "a"),
        descriptorPath: path.join(dir, "a", "descriptor.mod"),
      }),
      mod("workshop:2", "Beta", {
        contentPath: path.join(dir, "b"),
        descriptorPath: path.join(dir, "b", "descriptor.mod"),
      }),
      mod("workshop:3", "Gamma", {
        contentPath: path.join(dir, "c"),
        descriptorPath: path.join(dir, "c", "descriptor.mod"),
      }),
    ],
  };
  const saves2 = [];
  const service = createCampaignService({
    storageDirectory: path.join(root, "storage"),
    launcher: {
      getState: async () => state,
      saveSettings: async (patch) => {
        saves2.push(patch);
        if (patch.playsets) state.settings.playsets = patch.playsets;
        if (patch.activePlaysetId)
          state.settings.activePlaysetId = patch.activePlaysetId;
        return state.settings;
      },
    },
    isGameRunning: async () => false,
    launchRecords: async ({ campaignId }) =>
      (await recordsFor(campaignId)).filter(
        (item) => item.campaignId === campaignId,
      ),
  });
  const record = await service.bind({
    savePath: path.join(saves, "China.hoi4"),
    name: "中国战役",
  });
  return { root, state, service, record, saves2 };
}

const launchRecord = (campaignId, extra = {}) => ({
  id: "launch-1",
  purpose: "campaign",
  campaignId,
  instanceId: "default",
  gameVersion: "1.19.4",
  playsetId: "a",
  playsetName: "战役组合",
  members: [
    {
      id: "workshop:1",
      name: "Alpha",
      source: "workshop",
      enabled: true,
      stamp: "fs:1:1:1",
    },
  ],
  dlcIds: ["dlc1"],
  gameOptions: {},
  launchMode: "normal",
  startedAt: "2026-01-01T10:00:00.000Z",
  exitedAt: "2026-01-01T12:00:00.000Z",
  exit: { status: "exited", code: 0, crashed: false },
  ...extra,
});

test("a playset that still matches the recorded launch is simply selected", async (t) => {
  const { service, state, record } = await fixture(t, {
    recordsFor: async (id) => [launchRecord(id)],
  });
  void state;
  const result = await service.prepareContinue(record.id);
  assert.equal(result.created, false);
  assert.equal(result.playsetId, "a");
  assert.deepEqual(result.skippedNames, []);
});

test("a changed playset gets a new 当时的配置 playset next to the old one", async (t) => {
  const { service, state, record, saves2 } = await fixture(t, {
    recordsFor: async (id) => [launchRecord(id, { playsetId: "gone" })],
  });
  state.settings.playsets[0].modIds = [];
  state.settings.playsets[0].modOrder = [];
  const result = await service.prepareContinue(record.id);
  assert.equal(result.created, true);
  assert.notEqual(result.playsetId, "a");
  const created = state.settings.playsets.find(
    (p) => p.id === result.playsetId,
  );
  assert.equal(created.name, "中国战役 · 当时的配置");
  assert.deepEqual(created.modIds, ["workshop:1"]);
  assert.deepEqual(created.modOrder, ["workshop:1"]);
  assert.equal(state.settings.activePlaysetId, created.id);
  assert.equal(state.settings.playsets.length, 2);
  assert.ok(saves2.length >= 1);
});

test("a missing Steam mod stays a member so the fill flow can restore it", async (t) => {
  const { service, state, record } = await fixture(t, {
    recordsFor: async (id) => [
      launchRecord(id, {
        playsetId: "gone",
        members: [
          {
            id: "workshop:1",
            name: "Alpha",
            source: "workshop",
            enabled: true,
          },
          {
            id: "workshop:9",
            name: "Gone Mod",
            source: "workshop",
            enabled: true,
          },
        ],
      }),
    ],
  });
  state.mods = [mod("workshop:1", "Alpha")];
  const result = await service.prepareContinue(record.id);
  const created = state.settings.playsets.find(
    (p) => p.id === result.playsetId,
  );
  assert.deepEqual(created.modOrder, ["workshop:1", "workshop:9"]);
  assert.equal(created.modReferences.length, 1);
  assert.equal(created.modReferences[0].name, "Gone Mod");
  assert.deepEqual(result.skippedNames, []);
});

test("a missing local mod is skipped and named", async (t) => {
  const { service, state, record } = await fixture(t, {
    recordsFor: async (id) => [
      launchRecord(id, {
        playsetId: "gone",
        members: [
          {
            id: "local:mine",
            name: "我的补丁",
            source: "local",
            enabled: true,
          },
        ],
      }),
    ],
  });
  state.mods = [];
  const result = await service.prepareContinue(record.id);
  const created = state.settings.playsets.find(
    (p) => p.id === result.playsetId,
  );
  assert.deepEqual(created.modOrder, []);
  assert.deepEqual(result.skippedNames, ["我的补丁"]);
});

test("a different game version is reported instead of being reverted", async (t) => {
  const { service, record } = await fixture(t, {
    recordsFor: async (id) => [
      launchRecord(id, { playsetId: "gone", gameVersion: "1.18.0" }),
    ],
  });
  const result = await service.prepareContinue(record.id);
  assert.deepEqual(result.gameVersion, { from: "1.18.0", to: "1.19.4" });
});

test("a campaign that was never played keeps the current playset", async (t) => {
  const { service, state, record } = await fixture(t);
  const result = await service.prepareContinue(record.id);
  assert.equal(result.created, false);
  assert.equal(result.playsetId, state.settings.activePlaysetId);
  assert.equal(result.gameVersion, null);
});
