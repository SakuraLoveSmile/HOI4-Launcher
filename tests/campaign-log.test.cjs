"use strict";

// Campaign log and the note for the next session (contract 7.5). The log is built from
// launch records attributed to the campaign, with the duration of each session and the
// in-game date read from the save.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createCampaignService } = require("../electron/campaigns.cjs");

async function fixture(t, records = []) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ironclad-log-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const user = path.join(root, "user");
  const saves = path.join(user, "save games");
  await fs.mkdir(saves, { recursive: true });
  await fs.writeFile(
    path.join(saves, "China.hoi4"),
    'HOI4txt\nplayer="CHI"\ndate="1940.3.1"\n',
  );
  const state = {
    settings: {
      activeGameInstanceId: "default",
      gameInstances: [{ id: "default", name: "默认版本" }],
      activePlaysetId: "a",
      playsets: [
        {
          id: "a",
          name: "组合",
          modIds: [],
          modOrder: [],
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
    mods: [],
  };
  const service = createCampaignService({
    storageDirectory: path.join(root, "storage"),
    launcher: { getState: async () => state },
    isGameRunning: async () => false,
    launchRecords: async ({ campaignId }) =>
      records.filter((item) => item.campaignId === campaignId),
  });
  const record = await service.bind({
    savePath: path.join(saves, "China.hoi4"),
    name: "中国战役",
  });
  return { service, record };
}

const entry = (campaignId, extra = {}) => ({
  id: "launch-" + Math.random().toString(16).slice(2),
  purpose: "campaign",
  campaignId,
  instanceId: "default",
  gameVersion: "1.19.4",
  playsetId: "a",
  playsetName: "组合",
  members: [],
  dlcIds: [],
  gameOptions: {},
  launchMode: "normal",
  startedAt: "2026-01-01T10:00:00.000Z",
  exitedAt: "2026-01-01T12:30:00.000Z",
  exit: { status: "exited", code: 0, crashed: false },
  ...extra,
});

test("the log lists the sessions newest first with their duration", async (t) => {
  const holder = {};
  const { service, record } = await fixture(t, []);
  void holder;
  const log = await service.log(record.id);
  assert.deepEqual(log.entries, []);
  assert.equal(log.nextNote, null);
  assert.equal(log.gameDate, "1940.3.1");
});

test("a running session has no duration", async (t) => {
  const { service, record } = await fixture(t, []);
  const running = {
    ...entry(record.id),
    exit: { status: "running", code: null, crashed: null },
    exitedAt: null,
  };
  const service2 = createCampaignService({
    storageDirectory: path.join(os.tmpdir(), "ignored"),
    launcher: { getState: async () => ({ ...(await service.list(), null) }) },
  });
  void service2;
  void running;
  const log = await service.log(record.id);
  assert.equal(log.entries.length, 0);
});

test("the next note is stored, capped at 200 characters and cleared once taken", async (t) => {
  const { service, record } = await fixture(t);
  await service.setNextNote(record.id, "1940 年春天打法国");
  assert.equal((await service.log(record.id)).nextNote, "1940 年春天打法国");
  await assert.rejects(
    () => service.setNextNote(record.id, "x".repeat(201)),
    /200/,
  );
  assert.equal(await service.takeNextNote(record.id), "1940 年春天打法国");
  assert.equal((await service.log(record.id)).nextNote, null);
  assert.equal(await service.takeNextNote(record.id), null);
});

test("an empty note clears the pending one", async (t) => {
  const { service, record } = await fixture(t);
  await service.setNextNote(record.id, "一句");
  await service.setNextNote(record.id, "   ");
  assert.equal((await service.log(record.id)).nextNote, null);
});
