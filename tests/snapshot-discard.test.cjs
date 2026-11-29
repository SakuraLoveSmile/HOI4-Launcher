"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { randomUUID } = require("node:crypto");
const { createLauncherService } = require("../electron/launcher-service.cjs");
const {
  createPlaysetSnapshotService,
} = require("../electron/playset-snapshots.cjs");

// Round 49 measured two linked problems in the 组合快照 panel:
//   1. a cancelled capture deliberately keeps its partial directory ("未完成内容已保留"),
//      but nothing could ever remove it — a cancelled copy of a 0.92 GiB library left
//      ~56 MB behind forever;
//   2. `list()` threw above 500 directories with "请先整理", and since nothing could be
//      removed the panel became permanently unusable.
// Only directories WITHOUT a valid complete record may be discarded: saved snapshots are
// the user's content.
async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ironclad-r49-test-"));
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
  const storage = path.join(root, "playset-snapshots");
  const service = createPlaysetSnapshotService({
    storageDirectory: storage,
    launcher,
    isGameRunning: async () => false,
  });
  // An incomplete capture: capture.json + a partial content copy, no snapshot.json.
  const incomplete = randomUUID();
  await fs.mkdir(path.join(storage, incomplete, "mods", "00000", "content"), {
    recursive: true,
  });
  await fs.writeFile(
    path.join(storage, incomplete, "capture.json"),
    JSON.stringify({
      schemaVersion: 1,
      id: incomplete,
      name: "被取消的快照",
      createdAt: new Date().toISOString(),
      instanceId: "default",
      userData,
    }),
  );
  await fs.writeFile(
    path.join(storage, incomplete, "mods", "00000", "content", "a.txt"),
    "partial",
  );
  return { root, storage, service, userData, incomplete, launcher };
}

test("an incomplete capture is listed as retained and can be discarded", async (t) => {
  const f = await fixture(t);
  const before = await f.service.list();
  assert.equal(before.snapshots.length, 0);
  assert.equal(before.retainedDirectories.length, 1);
  assert.equal(before.retainedDirectories[0].status, "incomplete");

  const result = await f.service.discard(f.incomplete);
  assert.equal(result.discarded, true);
  // The directory and every file under it are gone.
  await assert.rejects(fs.stat(path.join(f.storage, f.incomplete)));
  const after = await f.service.list();
  assert.equal(after.retainedDirectories.length, 0);
});

test("a saved snapshot cannot be discarded from the panel", async (t) => {
  const f = await fixture(t);
  // A complete snapshot with no mods is valid (vanilla) and must be protected.
  const created = await f.service.create({ name: "已保存的快照" });
  await assert.rejects(f.service.discard(created.id), /已保存的组合快照/);
  // It is still there and still listed.
  const list = await f.service.list();
  assert.equal(list.snapshots.length, 1);
  assert.ok((await fs.stat(path.join(f.storage, created.id))).isDirectory());
});

test("discard rejects unknown ids and path traversal before touching anything", async (t) => {
  const f = await fixture(t);
  await assert.rejects(f.service.discard("../../etc"), /标识无效/);
  await assert.rejects(
    f.service.discard("00000000-0000-4000-8000-000000000000"),
  );
  // The incomplete capture is untouched.
  assert.ok((await fs.stat(path.join(f.storage, f.incomplete))).isDirectory());
});

test("a full list does not fail at the 500-directory cap", async (t) => {
  const f = await fixture(t);
  // 520 abandoned directories is what repeated cancels eventually produce.
  for (let index = 0; index < 520; index += 1) {
    const directory = path.join(f.storage, randomUUID());
    await fs.mkdir(directory);
    await fs.writeFile(
      path.join(directory, "capture.json"),
      JSON.stringify({
        schemaVersion: 1,
        id: path.basename(directory),
        name: "abandoned",
        createdAt: new Date().toISOString(),
        instanceId: "default",
        userData: f.userData,
      }),
    );
  }
  const list = await f.service.list();
  assert.equal(list.truncated, true);
  // The fixture's own incomplete capture may or may not land inside the first 500
  // entries depending on directory iteration order, so accept either count.
  assert.ok(
    list.retainedDirectories.length >= 499 &&
      list.retainedDirectories.length <= 500,
    `retained ${list.retainedDirectories.length}`,
  );
  assert.ok(
    list.notices.some((notice) => /超过 500 项/.test(notice)),
    "the truncation is reported instead of failing",
  );
  // Round 62: the notice must also say how many directories exist in total and how
  // many were left out — previously everything past 500 was invisible and uncounted.
  const notice = list.notices.find((text) => /超过 500 项/.test(text));
  assert.match(notice, /共 52\d 项/);
  const hidden = Number(/另有 (\d+) 项未显示/.exec(notice)?.[1]);
  assert.ok(hidden >= 20 && hidden <= 22, `hidden ${hidden}`);
  // And the entries that were returned can actually be discarded.
  const removed = await f.service.discard(list.retainedDirectories[0].id);
  assert.equal(removed.discarded, true);
});
