"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { createLauncherService } = require("../electron/launcher-service.cjs");
const { createModProjectService } = require("../electron/mod-projects.cjs");

// Round 48 measured the gap: creating a project publishes `mod/ironclad_project_<id>/`
// and a registration, and `canDelete` is false for anything carrying a projectId. The
// project subsystem had no delete either, so a project could never be removed from the
// launcher: the mod stayed in the library and the work tree plus snapshots stayed on disk.
async function fixture(t, { pinned = false } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ironclad-r48-test-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const settingsPath = path.join(root, "app", "settings.json");
  const documents = path.join(root, "documents");
  const userData = path.join(
    documents,
    "Paradox Interactive",
    "Hearts of Iron IV",
  );
  const game = path.join(root, "game");
  const modRoot = path.join(userData, "mod");
  await fs.mkdir(path.dirname(settingsPath), { recursive: true });
  await fs.mkdir(modRoot, { recursive: true });
  await fs.mkdir(game, { recursive: true });
  await fs.writeFile(path.join(game, "hoi4.exe"), "fixture");
  await fs.writeFile(
    path.join(game, "launcher-settings.json"),
    '{"rawVersion":"1.19.5.0"}',
  );
  const source = path.join(root, "source-pack");
  await fs.mkdir(path.join(source, "common"), { recursive: true });
  await fs.writeFile(
    path.join(source, "descriptor.mod"),
    'name="Base Pack"\nversion="1.0"\n',
  );
  await fs.writeFile(path.join(source, "common", "a.txt"), "content\n");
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
  const projects = createModProjectService({
    storageDirectory: path.join(root, "mod-projects"),
    getUserDataPath: async () => (await launcher.getState()).paths.userData,
    isGameRunning: async () => false,
    launcher,
  });
  const created = await projects.create({
    name: "我的二改",
    sourcePath: source,
    upstreamRef: null,
    baselineKnown: false,
  });
  if (pinned) {
    const state = await launcher.getState();
    await launcher.saveSettings({
      playsets: state.settings.playsets.map((item) => ({
        ...item,
        modOrder: [created.modId],
        modIds: [created.modId],
      })),
    });
  }
  return { root, userData, modRoot, launcher, projects, created };
}

test("deleting a project moves its published mod into the recoverable trash", async (t) => {
  const f = await fixture(t);
  const projectId = f.created.id;
  const modId = f.created.modId;
  const stem = modId.replace(/^local:/, "").replace(/\.mod$/, "");
  // Before: the mod folder, registration, project record and snapshots all exist.
  assert.ok(
    (await fs.readdir(f.modRoot)).includes(stem),
    "the published work tree exists",
  );
  assert.ok(
    (
      await fs.stat(
        path.join(
          f.root,
          "mod-projects",
          "projects",
          projectId,
          "project.json",
        ),
      )
    ).isFile(),
    "the project record exists",
  );

  const result = await f.projects.remove(projectId);
  assert.equal(result.id, projectId);
  assert.ok(result.trashId, "a trash entry was created");

  // After: the mod is gone from the library and nothing is left in mod/.
  assert.deepEqual(await fs.readdir(f.modRoot), []);
  // The published content is restorable from the shared trash location.
  const trash = path.join(f.userData, "ironclad-mod-trash", result.trashId);
  const manifest = JSON.parse(
    await fs.readFile(path.join(trash, "manifest.json"), "utf8"),
  );
  assert.equal(manifest.operation, "remove-local-mod");
  assert.equal(manifest.modId, modId);
  assert.deepEqual(manifest.entries.map((entry) => entry.backupName).sort(), [
    "content",
    "registration.mod",
  ]);
  assert.ok(
    (await fs.stat(path.join(trash, "content", "common", "a.txt"))).isFile(),
    "the work tree is inside the trash entry",
  );
  // The project record directory is gone.
  await assert.rejects(
    fs.stat(path.join(f.root, "mod-projects", "projects", projectId)),
  );
});

test("a project still used by a playset refuses to be deleted", async (t) => {
  const f = await fixture(t, { pinned: true });
  await assert.rejects(f.projects.remove(f.created.id), /仍在播放集中使用/);
  // Nothing moved: the mod and the project record are still there.
  assert.equal((await fs.readdir(f.modRoot)).length, 2);
  assert.ok(
    (
      await fs.stat(
        path.join(
          f.root,
          "mod-projects",
          "projects",
          f.created.id,
          "project.json",
        ),
      )
    ).isFile(),
    "the project record survives a refused delete",
  );
});

test("an unknown project id is rejected without touching the filesystem", async (t) => {
  const f = await fixture(t);
  await assert.rejects(f.projects.remove("not-a-uuid"), /无效|标识|不存在/);
  await assert.rejects(
    f.projects.remove("00000000-0000-4000-8000-000000000000"),
    /不存在|NOT_FOUND/,
  );
  // The real project is untouched.
  assert.ok((await fs.readdir(f.modRoot)).length >= 1);
});

test("a deleted project no longer appears in the list", async (t) => {
  const f = await fixture(t);
  assert.equal((await f.projects.list()).projects.length, 1);
  await f.projects.remove(f.created.id);
  assert.equal((await f.projects.list()).projects.length, 0);
});
