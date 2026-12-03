"use strict";

// Attributing a plain launch to a campaign (contract 7.5): the record only joins a
// campaign when exactly one bound save changed while the game ran. Two candidates are
// ambiguous and must stay unattributed rather than guessed.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createCampaignService } = require("../electron/campaigns.cjs");

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ironclad-attrib-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const user = path.join(root, "user");
  const saves = path.join(user, "save games");
  await fs.mkdir(saves, { recursive: true });
  for (const name of ["China", "France"]) {
    await fs.writeFile(
      path.join(saves, name + ".hoi4"),
      'HOI4txt\nplayer="' + name.slice(0, 3).toUpperCase() + '"\n',
    );
  }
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
  });
  const china = await service.bind({
    savePath: path.join(saves, "China.hoi4"),
    name: "中国战役",
  });
  const france = await service.bind({
    savePath: path.join(saves, "France.hoi4"),
    name: "法国战役",
  });
  return { root, saves, service, china, france };
}

const at = (hours) => new Date(Date.UTC(2026, 0, 1, hours)).toISOString();

test("exactly one changed save is attributed to its campaign", async (t) => {
  const { saves, service, china } = await fixture(t);
  const stamp = new Date(Date.UTC(2026, 0, 1, 11));
  await fs.utimes(path.join(saves, "China.hoi4"), stamp, stamp);
  const result = await service.attributeLaunch({
    startedAt: at(10),
    exitedAt: at(12),
  });
  assert.equal(result.campaignId, china.id);
});

test("no changed save means no attribution, not a guess", async (t) => {
  const { service } = await fixture(t);
  const result = await service.attributeLaunch({
    startedAt: at(0),
    exitedAt: at(1),
  });
  assert.equal(result.campaignId, null);
});

test("two changed saves stay unattributed", async (t) => {
  const { saves, service } = await fixture(t);
  const stamp = new Date(Date.UTC(2026, 0, 1, 11));
  for (const name of ["China", "France"])
    await fs.utimes(path.join(saves, name + ".hoi4"), stamp, stamp);
  const result = await service.attributeLaunch({
    startedAt: at(10),
    exitedAt: at(12),
  });
  assert.equal(result.campaignId, null);
  assert.equal(result.ambiguous, 2);
});

test("a save changed outside the window is ignored", async (t) => {
  const { saves, service } = await fixture(t);
  const stamp = new Date(Date.UTC(2026, 0, 1, 20));
  await fs.utimes(path.join(saves, "China.hoi4"), stamp, stamp);
  const result = await service.attributeLaunch({
    startedAt: at(10),
    exitedAt: at(12),
  });
  assert.equal(result.campaignId, null);
});
