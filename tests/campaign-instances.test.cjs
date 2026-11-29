"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { createLauncherService } = require("../electron/launcher-service.cjs");
const { createCampaignService } = require("../electron/campaigns.cjs");

// Round 47 measured: campaigns belong to the version instance they were bound in, and
// scanRecords skipped the others with a bare `continue`. Switching versions therefore
// emptied the list with no explanation — two bound campaigns, page says none exist.
async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ironclad-r47-test-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const settingsPath = path.join(root, "app", "settings.json");
  const documents = path.join(root, "documents");
  const userData = path.join(
    documents,
    "Paradox Interactive",
    "Hearts of Iron IV",
  );
  const game = path.join(root, "game");
  const saves = path.join(userData, "save games");
  await fs.mkdir(path.join(userData, "mod"), { recursive: true });
  await fs.mkdir(saves, { recursive: true });
  await fs.mkdir(path.dirname(settingsPath), { recursive: true });
  await fs.mkdir(game, { recursive: true });
  await fs.writeFile(path.join(game, "hoi4.exe"), "fixture");
  await fs.writeFile(
    path.join(game, "launcher-settings.json"),
    '{"rawVersion":"1.19.5.0"}',
  );
  await fs.writeFile(path.join(saves, "a.hoi4"), "A");
  await fs.writeFile(path.join(saves, "b.hoi4"), "B");
  const launcher = createLauncherService({
    settingsPath,
    documentsPath: documents,
    steamRoots: [],
    processProbe: async () => null,
    spawnProcess: () => {
      throw new Error("never spawn");
    },
  });
  await launcher.saveSettings({
    gameDirectory: game,
    playsets: [{ id: "default", name: "默认预设", modOrder: [], modIds: [] }],
    activePlaysetId: "default",
  });
  const campaigns = createCampaignService({
    storageDirectory: path.join(root, "campaigns"),
    launcher,
    isGameRunning: async () => false,
  });
  return { root, game, saves, launcher, campaigns };
}

test("campaigns from another version instance are counted, not silently dropped", async (t) => {
  const f = await fixture(t);
  await f.campaigns.bind({
    savePath: path.join(f.saves, "a.hoi4"),
    name: "甲",
  });
  await f.campaigns.bind({
    savePath: path.join(f.saves, "b.hoi4"),
    name: "乙",
  });
  const before = await f.campaigns.list();
  assert.equal(before.campaigns.length, 2);
  // Nothing belongs to another instance yet.
  assert.equal(before.otherInstances, 0);

  const game2 = path.join(f.root, "game2");
  await fs.mkdir(game2, { recursive: true });
  await fs.writeFile(path.join(game2, "hoi4.exe"), "fixture2");
  await fs.writeFile(
    path.join(game2, "launcher-settings.json"),
    '{"rawVersion":"1.19.4.0"}',
  );
  await f.launcher.createGameInstance({
    name: "旧版本",
    gameDirectory: game2,
  });
  const after = await f.campaigns.list();
  assert.equal(after.campaigns.length, 0);
  // The count is what lets the empty state say where the two records went.
  assert.equal(after.otherInstances, 2);
});

test("the count stays zero when the instance has no records at all", async (t) => {
  const f = await fixture(t);
  const list = await f.campaigns.list();
  assert.deepEqual(list.campaigns, []);
  assert.equal(list.otherInstances, 0);
});

test("a bound campaign in the active instance is still listed normally", async (t) => {
  const f = await fixture(t);
  await f.campaigns.bind({
    savePath: path.join(f.saves, "a.hoi4"),
    name: "唯一的战役",
  });
  const list = await f.campaigns.list();
  assert.equal(list.campaigns.length, 1);
  assert.equal(list.campaigns[0].name, "唯一的战役");
  assert.equal(list.campaigns[0].available, true);
  assert.equal(list.otherInstances, 0);
});
