"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { DatabaseSync } = require("node:sqlite");
const { createLauncherService } = require("../electron/launcher-service.cjs");

// Round 44 measured that importing a playset document kept the name from the file
// verbatim: exporting 自用 and importing it back produced "自用 / 原版 / 自用", and three
// imports produced four playsets called 自用. That is the same indistinguishable pair
// round 42 removed from the copy and rename dialogs.
async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ironclad-r44-test-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const settingsPath = path.join(root, "app", "settings.json");
  const documents = path.join(root, "documents");
  const userData = path.join(
    documents,
    "Paradox Interactive",
    "Hearts of Iron IV",
  );
  const game = path.join(root, "game");
  await fs.mkdir(path.dirname(settingsPath), { recursive: true });
  await fs.mkdir(path.join(userData, "mod"), { recursive: true });
  await fs.mkdir(game, { recursive: true });
  await fs.writeFile(path.join(game, "hoi4.exe"), "fixture");
  await fs.writeFile(
    path.join(game, "launcher-settings.json"),
    '{"rawVersion":"1.19.5.0"}',
  );
  const workshop = path.join(game, "workshop", "content", "1158310", "8001");
  await fs.mkdir(workshop, { recursive: true });
  await fs.writeFile(path.join(workshop, "descriptor.mod"), 'name="Pack"');
  await fs.writeFile(path.join(workshop, "a.txt"), "content");
  await fs.writeFile(
    path.join(userData, "mod", "ugc_8001.mod"),
    `name="Pack"\npath="${workshop.replace(/\\/g, "/")}"\n`,
  );
  const service = createLauncherService({
    settingsPath,
    documentsPath: documents,
    steamRoots: [],
    processProbe: async () => null,
    spawnProcess: () => {
      throw new Error("never spawn");
    },
  });
  return { root, game, userData, settingsPath, service };
}

test("importing your own export does not create a second identical name", async (t) => {
  const f = await fixture(t);
  await f.service.saveSettings({
    gameDirectory: f.game,
    playsets: [
      {
        id: "mine",
        name: "自用",
        modOrder: ["workshop:8001"],
        modIds: ["workshop:8001"],
      },
      { id: "vanilla", name: "原版", modOrder: [], modIds: [] },
    ],
    activePlaysetId: "mine",
  });
  const exported = await f.service.exportPlayset("mine");
  const imported = await f.service.importPlayset(
    JSON.stringify(exported.document),
  );
  const names = imported.settings.playsets.map((item) => item.name);
  assert.deepEqual(names, ["自用", "原版", "自用 (2)"]);
  assert.equal(new Set(names).size, names.length);
  // The imported one is the active one, as before.
  const active = imported.settings.playsets.find(
    (item) => item.id === imported.settings.activePlaysetId,
  );
  assert.equal(active.origin, "file");
  assert.equal(active.name, "自用 (2)");
});

test("repeated imports count up instead of piling up identical names", async (t) => {
  const f = await fixture(t);
  await f.service.saveSettings({
    gameDirectory: f.game,
    playsets: [
      {
        id: "mine",
        name: "自用",
        modOrder: ["workshop:8001"],
        modIds: ["workshop:8001"],
      },
    ],
    activePlaysetId: "mine",
  });
  const exported = await f.service.exportPlayset("mine");
  const document = JSON.stringify(exported.document);
  await f.service.importPlayset(document);
  await f.service.importPlayset(document);
  const third = await f.service.importPlayset(document);
  assert.deepEqual(
    third.settings.playsets.map((item) => item.name),
    ["自用", "自用 (2)", "自用 (3)", "自用 (4)"],
  );
});

test("an import whose name is free keeps the name from the file", async (t) => {
  const f = await fixture(t);
  await f.service.saveSettings({
    gameDirectory: f.game,
    playsets: [
      {
        id: "mine",
        name: "自用",
        modOrder: ["workshop:8001"],
        modIds: ["workshop:8001"],
      },
    ],
    activePlaysetId: "mine",
  });
  const exported = await f.service.exportPlayset("mine");
  const document = exported.document;
  const imported = await f.service.importPlayset(
    JSON.stringify({ ...document, name: "朋友的配置" }),
  );
  assert.ok(
    imported.settings.playsets.some((item) => item.name === "朋友的配置"),
    "a free name is used verbatim",
  );
});

test("importing an official playset that clashes with a local one renames it", async (t) => {
  const f = await fixture(t);
  const db = new DatabaseSync(path.join(f.userData, "launcher-v2.sqlite"));
  db.exec(`
    CREATE TABLE playsets (id TEXT PRIMARY KEY, name TEXT, isActive INTEGER, isRemoved INTEGER, loadOrder TEXT);
    CREATE TABLE mods (id TEXT PRIMARY KEY, steamId TEXT, pdxId TEXT, gameRegistryId TEXT, name TEXT, displayName TEXT, dirPath TEXT, archivePath TEXT, source TEXT, version TEXT, keepLatest INTEGER);
    CREATE TABLE playsets_mods (playsetId TEXT, modId TEXT, position INTEGER, enabled INTEGER);
    CREATE TABLE playsets_dlcs (playsetId TEXT, dlcId TEXT, enabled INTEGER);
  `);
  db.prepare(
    "INSERT INTO playsets (id, name, isActive, isRemoved, loadOrder) VALUES (?, ?, ?, ?, ?)",
  ).run("official-1", "默认预设", 1, 0, "custom");
  db.close();
  await f.service.saveSettings({
    gameDirectory: f.game,
    playsets: [{ id: "mine", name: "默认预设", modOrder: [], modIds: [] }],
    activePlaysetId: "mine",
  });
  const available = await f.service.getOfficialPlaysets();
  const first = await f.service.importOfficialPlaysets(
    available.playsets.map((item) => item.sourceId),
  );
  assert.deepEqual(
    first.state.settings.playsets.map((item) => item.name),
    ["默认预设", "默认预设 (2)"],
  );
  // Importing the same official set again keeps counting.
  const second = await f.service.importOfficialPlaysets(
    available.playsets.map((item) => item.sourceId),
  );
  const names = second.state.settings.playsets.map((item) => item.name);
  assert.equal(new Set(names).size, names.length);
  assert.ok(names.includes("默认预设 (3)"));
});
