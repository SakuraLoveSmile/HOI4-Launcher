"use strict";

// Campaign status and comparison (contract 7.2). These cover the order of the status
// kinds and the fact that a change is described, not just counted: the page prints one
// pill and one "since you last played" list from this data.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createCampaignService } = require("../electron/campaigns.cjs");

function launchRecord(campaignId, extra = {}) {
  return {
    id: "launch-1",
    purpose: "campaign",
    campaignId,
    instanceId: "default",
    gameVersion: "1.19.4",
    playsetId: "a",
    playsetName: "组合",
    members: [
      {
        id: "workshop:1",
        name: "Test Mod",
        source: "workshop",
        enabled: true,
        stamp: "fs:0:0:0",
        updatedAt: null,
      },
    ],
    dlcIds: [],
    gameOptions: {},
    launchMode: "normal",
    startedAt: "2026-01-01T10:00:00.000Z",
    exitedAt: "2026-01-01T12:00:00.000Z",
    exit: { status: "exited", code: 0, crashed: false },
    ...extra,
  };
}

async function fixture(t, recordsFor = () => []) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ironclad-status-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const user = path.join(root, "user");
  const saves = path.join(user, "save games");
  const mod = path.join(root, "mod");
  await fs.mkdir(saves, { recursive: true });
  await fs.mkdir(mod);
  await fs.writeFile(
    path.join(saves, "China.hoi4"),
    'HOI4txt\nplayer="CHI"\ndate="1939.1.1"\n',
  );
  await fs.writeFile(path.join(mod, "descriptor.mod"), 'name="Test Mod"');
  const state = {
    settings: {
      activeGameInstanceId: "default",
      gameInstances: [{ id: "default", name: "默认版本" }],
      activePlaysetId: "a",
      playsets: [
        {
          id: "a",
          name: "组合",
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
    dlc: { items: [], disabledIds: [] },
    mods: [
      {
        id: "workshop:1",
        name: "Test Mod",
        source: "workshop",
        remoteId: "1",
        available: true,
        contentPath: mod,
        descriptorPath: path.join(mod, "descriptor.mod"),
      },
    ],
  };
  let recordId = null;
  const service = createCampaignService({
    storageDirectory: path.join(root, "storage"),
    launcher: { getState: async () => state },
    isGameRunning: async () => false,
    launchRecords: async ({ campaignId }) =>
      recordsFor(campaignId).filter((item) => item.campaignId === campaignId),
  });
  const record = await service.bind({
    savePath: path.join(saves, "China.hoi4"),
    name: "中国战役",
  });
  recordId = record.id;
  return { root, state, service, record, mod, id: recordId };
}

test("a freshly bound campaign is new, with a baseline-new line", async (t) => {
  const { service } = await fixture(t);
  const { campaigns } = await service.list();
  assert.equal(campaigns[0].status.kind, "new");
  assert.deepEqual(
    campaigns[0].comparison.map((item) => item.kind),
    ["baseline-new"],
  );
  assert.equal(campaigns[0].playtime.sessions, 0);
  assert.equal(campaigns[0].country, "CHI");
  assert.equal(campaigns[0].gameDate, "1939.1.1");
});

test("an unchanged campaign is same, and the unchanged aspects are listed", async (t) => {
  // An empty playset on both sides: nothing to compare, so every aspect is unchanged.
  const { service, state, id } = await fixture(t, () => [launchRecord(id, { members: [] })]);
  state.settings.playsets[0].modIds = [];
  state.settings.playsets[0].modOrder = [];
  const { campaigns } = await service.list();
  assert.equal(campaigns[0].status.kind, "same");
  const unchanged = campaigns[0].comparison.find(
    (item) => item.kind === "unchanged",
  );
  assert.deepEqual(unchanged.aspects, ["order", "dlc", "game"]);
});

test("a missing mod wins over every other status kind", async (t) => {
  const { service, state, id } = await fixture(t, () => [launchRecord(id)]);
  state.mods = [];
  const { campaigns } = await service.list();
  assert.equal(campaigns[0].status.kind, "mods-missing");
  assert.equal(campaigns[0].status.count, 1);
  assert.deepEqual(
    campaigns[0].comparison.find((item) => item.kind === "missing"),
    { kind: "missing", name: "Test Mod", source: "workshop", reason: "unsubscribed" },
  );
});

test("playtime comes from the records that belong to the campaign", async (t) => {
  const { service, state, id } = await fixture(t, () => [launchRecord(id)]);
  state.mods = [];
  const { campaigns } = await service.list();
  assert.equal(campaigns[0].playtime.sessions, 1);
  assert.equal(campaigns[0].playtime.totalMs, 2 * 60 * 60 * 1000);
  assert.equal(campaigns[0].playtime.lastPlayedAt, "2026-01-01T10:00:00.000Z");
});

test("a changed content stamp is reported as an update", async (t) => {
  const { service, id } = await fixture(t, () => [launchRecord(id)]);
  const { campaigns } = await service.list();
  assert.equal(campaigns[0].status.kind, "mods-updated");
  assert.equal(campaigns[0].status.count, 1);
  const updated = campaigns[0].comparison.find((item) => item.kind === "updated");
  assert.equal(updated.name, "Test Mod");
  assert.equal(updated.source, "workshop");
});
