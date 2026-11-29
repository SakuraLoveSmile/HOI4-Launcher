"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const maintenance = require("../electron/maintenance-service.cjs");

// Round 35 measured two things about "备份并清理缓存":
//   1. The payload is moved into `ironclad-cache-backups` inside the same user
//      directory, so total disk usage is unchanged (11 MB before, 11 MB after).
//   2. Nothing could ever remove a backup: five clears left six backups and 66 MB,
//      and neither the service nor the UI offered a delete.
//
// Deleting is now allowed only where it cannot destroy the only copy.
async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ironclad-r35-test-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const gameDirectory = path.join(root, "game");
  const userData = path.join(root, "userdata");
  await fs.mkdir(gameDirectory, { recursive: true });
  await fs.mkdir(userData, { recursive: true });
  await fs.writeFile(path.join(gameDirectory, "hoi4.exe"), "fixture");
  await fs.writeFile(
    path.join(gameDirectory, "launcher-settings.json"),
    JSON.stringify({
      rawVersion: "1.19.5.0",
      gameCachePaths: ["shadercache/", "mod/"],
    }),
  );
  const seed = async (relative, content) => {
    const target = path.join(userData, relative);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content);
  };
  await seed("shadercache/s.bin", "shader");
  await seed("mod/alpha.mod", 'name="Alpha"');
  return { root, gameDirectory, userData, seed };
}

test("a cache-only backup can be deleted and its payload is cache the game rebuilds", async (t) => {
  const f = await fixture(t);
  const backup = await maintenance.backupAndClearCache({
    gameDirectory: f.gameDirectory,
    userData: f.userData,
    targetIds: ["shadercache"],
  });
  const [listed] = await maintenance.listCacheBackups({ userData: f.userData });
  assert.equal(listed.deletable, true);
  const result = await maintenance.deleteCacheBackup({
    userData: f.userData,
    id: backup.id,
  });
  assert.equal(result.deleted, true);
  assert.equal(
    (await maintenance.listCacheBackups({ userData: f.userData })).length,
    0,
  );
});

test("a backup holding user content refuses deletion until it is restored", async (t) => {
  const f = await fixture(t);
  const backup = await maintenance.backupAndClearCache({
    gameDirectory: f.gameDirectory,
    userData: f.userData,
    targetIds: ["mod"],
  });
  const [listed] = await maintenance.listCacheBackups({ userData: f.userData });
  assert.equal(listed.deletable, false);
  assert.match(listed.deleteBlockedReason, /用户内容/);
  await assert.rejects(
    maintenance.deleteCacheBackup({ userData: f.userData, id: backup.id }),
    /用户内容/,
  );
  // The payload — the only copy while cleared — must still be inside the backup.
  const store = path.join(f.userData, "ironclad-cache-backups");
  const payload = await fs.readFile(
    path.join(store, backup.id, "data", "mod", "alpha.mod"),
    "utf8",
  );
  assert.equal(payload, 'name="Alpha"');
  // Once restored, only bookkeeping remains and deletion becomes allowed. A restore
  // over freshly recreated content leaves a "restore-displaced" backup as well, so
  // find the original by id rather than assuming a single entry.
  await f.seed("mod/alpha.mod", 'name="Alpha"');
  await maintenance.restoreCacheBackup({ userData: f.userData, id: backup.id });
  const after = (
    await maintenance.listCacheBackups({ userData: f.userData })
  ).find((item) => item.id === backup.id);
  assert.equal(after.status, "restored");
  assert.equal(after.deletable, true);
  await maintenance.deleteCacheBackup({ userData: f.userData, id: backup.id });
  assert.ok(
    !(await maintenance.listCacheBackups({ userData: f.userData })).some(
      (item) => item.id === backup.id,
    ),
  );
});

test("an invalid backup id is rejected before any filesystem work", async (t) => {
  const f = await fixture(t);
  for (const id of ["../../etc", "", "not-a-uuid", null, 42])
    await assert.rejects(
      maintenance.deleteCacheBackup({ userData: f.userData, id }),
      /标识无效/,
    );
});

test("deleting a restored backup leaves the restored files untouched", async (t) => {
  const f = await fixture(t);
  const backup = await maintenance.backupAndClearCache({
    gameDirectory: f.gameDirectory,
    userData: f.userData,
    targetIds: ["mod"],
  });
  await f.seed("mod/alpha.mod", 'name="Alpha"');
  await maintenance.restoreCacheBackup({
    userData: f.userData,
    id: backup.id,
  });
  await maintenance.deleteCacheBackup({ userData: f.userData, id: backup.id });
  assert.equal(
    await fs.readFile(path.join(f.userData, "mod", "alpha.mod"), "utf8"),
    'name="Alpha"',
  );
});

test("the service tells the UI which backups may be removed", async (t) => {
  const f = await fixture(t);
  await maintenance.backupAndClearCache({
    gameDirectory: f.gameDirectory,
    userData: f.userData,
    targetIds: ["shadercache"],
  });
  await maintenance.backupAndClearCache({
    gameDirectory: f.gameDirectory,
    userData: f.userData,
    targetIds: ["mod"],
  });
  const listed = await maintenance.listCacheBackups({ userData: f.userData });
  assert.equal(listed.length, 2);
  // Exactly one of the two holds user content, and it is the one marked undeletable.
  assert.equal(listed.filter((item) => item.deletable).length, 1);
  for (const item of listed) {
    assert.equal(typeof item.deletable, "boolean");
    if (!item.deletable) assert.ok(item.deleteBlockedReason);
  }
});
