"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const {
  removeLocalMod,
  listTrash,
  restoreTrash,
  deleteTrash,
} = require("../electron/mod-removal.cjs");

// Round 36 measured the gap: deleting a local mod moved its content into
// `ironclad-mod-trash/<uuid>` and told the user only "模组删除操作已完成". Nothing showed
// the location, nothing could list what was there, and nothing could reclaim the
// space — a real 12 MB mod left 12 MB behind per delete. The manifest already recorded
// every original path, so both a listing and an undo are cheap.
async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ironclad-r36-test-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const userData = path.join(root, "userdata");
  const modDir = path.join(userData, "mod");
  await fs.mkdir(path.join(modDir, "alpha"), { recursive: true });
  await fs.writeFile(
    path.join(modDir, "alpha.mod"),
    'name="Alpha"\npath="mod/alpha"\n',
  );
  await fs.writeFile(path.join(modDir, "alpha", "events.txt"), "content");
  const deleted = await removeLocalMod({
    userData,
    mod: {
      id: "local:alpha.mod",
      name: "Alpha",
      source: "local",
      descriptorPath: path.join(modDir, "alpha.mod"),
      contentPath: path.join(modDir, "alpha"),
    },
  });
  return { root, userData, modDir, deleted };
}

test("a deleted local mod is listed with where it came from", async (t) => {
  const f = await fixture(t);
  const listed = await listTrash({ userData: f.userData });
  assert.equal(listed.length, 1);
  const [item] = listed;
  assert.equal(item.modId, "local:alpha.mod");
  assert.equal(item.modName, "Alpha");
  assert.equal(item.restorable, true);
  // Both the content directory and the registration file, as user-data-relative paths.
  assert.deepEqual(item.locations.sort(), ["mod/alpha", "mod/alpha.mod"]);
  assert.ok(Date.parse(item.createdAt) > 0);
});

test("undo puts every file back exactly where it was", async (t) => {
  const f = await fixture(t);
  const [item] = await listTrash({ userData: f.userData });
  const result = await restoreTrash({ userData: f.userData, id: item.id });
  assert.equal(result.restored.length, 2);
  assert.equal(
    await fs.readFile(path.join(f.modDir, "alpha.mod"), "utf8"),
    'name="Alpha"\npath="mod/alpha"\n',
  );
  assert.equal(
    await fs.readFile(path.join(f.modDir, "alpha", "events.txt"), "utf8"),
    "content",
  );
  // The trash entry is gone, so the listing does not claim a restored mod is pending.
  assert.deepEqual(await listTrash({ userData: f.userData }), []);
});

test("undo refuses when the original location is occupied again", async (t) => {
  const f = await fixture(t);
  const [item] = await listTrash({ userData: f.userData });
  await fs.writeFile(path.join(f.modDir, "alpha.mod"), "someone else");
  await assert.rejects(
    restoreTrash({ userData: f.userData, id: item.id }),
    /原位置已有同名文件/,
  );
  // Nothing was moved: the backup still holds both files. The listing marks it as not
  // restorable while the original location is occupied — that is honest, and the UI
  // can explain why the undo button is unavailable.
  const listed = await listTrash({ userData: f.userData });
  assert.equal(listed.length, 1);
  assert.equal(listed[0].restorable, false);
  assert.equal(
    await fs.readFile(
      path.join(
        f.userData,
        "ironclad-mod-trash",
        listed[0].id,
        "registration.mod",
      ),
      "utf8",
    ),
    'name="Alpha"\npath="mod/alpha"\n',
  );
});

test("a trash entry can be removed to reclaim its space", async (t) => {
  const f = await fixture(t);
  const [item] = await listTrash({ userData: f.userData });
  const trash = path.join(f.userData, "ironclad-mod-trash");
  assert.equal((await fs.readdir(trash)).length, 1);
  await deleteTrash({ userData: f.userData, id: item.id });
  assert.equal((await fs.readdir(trash)).length, 0);
  // The original mod is not affected by clearing the trash.
  assert.deepEqual(await fs.readdir(f.modDir), []);
});

test("invalid ids and unreadable entries are handled without touching files", async (t) => {
  const f = await fixture(t);
  for (const id of ["../../etc", "", "not-a-uuid", null, 42]) {
    await assert.rejects(
      restoreTrash({ userData: f.userData, id }),
      /标识无效/,
    );
    await assert.rejects(deleteTrash({ userData: f.userData, id }), /标识无效/);
  }
  // A hand-made directory without a valid manifest is still reported (it uses space).
  const stray = path.join(
    f.userData,
    "ironclad-mod-trash",
    "0".repeat(8) + "-0000-4000-8000-" + "0".repeat(12),
  );
  await fs.mkdir(stray, { recursive: true });
  const listed = await listTrash({ userData: f.userData });
  assert.equal(listed.length, 2);
  assert.equal(listed.filter((item) => item.restorable).length, 1);
  await assert.rejects(
    restoreTrash({ userData: f.userData, id: path.basename(stray) }),
    /无效/,
  );
});

test("listing an absent trash directory returns nothing instead of creating it", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ironclad-r36-empty-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const userData = path.join(root, "userdata");
  await fs.mkdir(userData, { recursive: true });
  assert.deepEqual(await listTrash({ userData }), []);
  assert.deepEqual(await fs.readdir(userData), []);
});
