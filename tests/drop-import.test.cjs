"use strict";

// Drop import (roadmap-3 contract 12). The security cases are the point: nothing is
// written before a confirmed commit, and a file that changes in between is refused.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createDropImportService } = require("../electron/drop-import.cjs");

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ironclad-drop-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const userData = path.join(root, "user");
  await fs.mkdir(path.join(userData, "save games"), { recursive: true });
  const created = [];
  const removed = [];
  const service = createDropImportService({
    storageDirectory: path.join(root, "storage"),
    service: {
      getState: async () => ({
        game: { version: "1.19.4" },
        paths: { userData },
        mods: [
          { id: "workshop:1", name: "Kaiserreich", source: "workshop" },
          { id: "workshop:2", name: "Another", source: "workshop" },
        ],
        settings: {
          playsets: [
            {
              id: "default",
              name: "Current",
              modOrder: ["workshop:1", "workshop:2"],
              modIds: ["workshop:1", "workshop:2"],
            },
          ],
          activePlaysetId: "default",
        },
      }),
      importPlayset: async (text) => ({
        settings: {
          playsets: [{ id: "playset-1", name: JSON.parse(text).name || "导入" }],
        },
      }),
      deletePlayset: async (id) => removed.push(id),
    },
    campaigns: {
      list: async () => ({ campaigns: [] }),
      bind: async ({ savePath, name }) => ({ id: "campaign-1", savePath, name }),
      remove: async (id) => removed.push(id),
    },
    projects: {
      create: async (input) => {
        created.push(input);
        return {
          project: { id: "project-1" },
          modId: "local:ironclad_project_project-1.mod",
        };
      },
      remove: async (id) => removed.push(id),
    },
    isGameRunning: async () => false,
  });
  return { root, userData, service, created, removed };
}

async function modFolder(root, name = "Test Mod", dependencies = ["Kaiserreich", "Not Installed"]) {
  const folder = path.join(root, "mod-src");
  await fs.mkdir(folder, { recursive: true });
  await fs.writeFile(
    path.join(folder, "descriptor.mod"),
    'name="' +
      name +
      '"\nversion="1.2"\ndependencies={\n' +
      dependencies.map((entry) => '\t"' + entry + '"').join("\n") +
      "\n}\nreplace_path=\"history\"\n",
  );
  await fs.writeFile(path.join(folder, "events.txt"), "x");
  return folder;
}

test("a folder with descriptor.mod is recognised as a project", async (t) => {
  const { root, service } = await fixture(t);
  const folder = await modFolder(root);
  const result = await service.inspect(folder);
  assert.equal(result.kind, "project");
  assert.equal(result.project.descriptorFound, true);
  assert.equal(result.project.name, "Test Mod");
  assert.equal(result.project.supportedVersion, "1.2");
  assert.deepEqual(result.project.replacePaths, ["history"]);
  assert.deepEqual(result.project.references, [
    { name: "Kaiserreich", inLibrary: true },
    { name: "Not Installed", inLibrary: false },
  ]);
  assert.deepEqual(result.project.insertAfter, {
    modId: "workshop:1",
    name: "Kaiserreich",
  });
});

test("insertAfter uses the last declared reference that is in the current playset", async (t) => {
  const { root, service } = await fixture(t);
  const folder = await modFolder(root, "Ordered", ["Kaiserreich", "Another"]);
  const result = await service.inspect(folder);
  assert.deepEqual(result.project.insertAfter, {
    modId: "workshop:2",
    name: "Another",
  });
});

test("insertAfter is null when no declared reference is in the current playset", async (t) => {
  const { root, service } = await fixture(t);
  const other = path.join(root, "other-src");
  await fs.mkdir(other, { recursive: true });
  await fs.writeFile(
    path.join(other, "descriptor.mod"),
    'name="No known reference"\ndependencies={"Missing"}\n',
  );
  const missing = await service.inspect(other);
  assert.equal(missing.project.insertAfter, null);
  const noReferences = path.join(root, "no-references");
  await fs.mkdir(noReferences, { recursive: true });
  await fs.writeFile(
    path.join(noReferences, "descriptor.mod"),
    'name="No references"\n',
  );
  const none = await service.inspect(noReferences);
  assert.equal(none.project.insertAfter, null);
});

test("a folder without descriptor.mod is refused", async (t) => {
  const { root, service } = await fixture(t);
  const folder = path.join(root, "empty");
  await fs.mkdir(folder);
  const result = await service.inspect(folder);
  assert.equal(result.kind, "project");
  assert.equal(result.project.descriptorFound, false);
  assert.ok(result.project.limitError);
});

test("a symlink and an unknown extension are refused", async (t) => {
  const { root, service } = await fixture(t);
  const folder = await modFolder(root);
  const link = path.join(root, "link");
  await fs.symlink(folder, link);
  await assert.rejects(() => service.inspect(link), /不能导入/);
  const text = path.join(root, "notes.txt");
  await fs.writeFile(text, "hello");
  await assert.rejects(() => service.inspect(text), /不能导入/);
});

test("the token expires and cannot be reused", async (t) => {
  const { root, service } = await fixture(t);
  const folder = await modFolder(root);
  const first = await service.inspect(folder);
  await service.commit({ token: first.token, name: "第一批" });
  await assert.rejects(
    () => service.commit({ token: first.token, name: "第二批" }),
    /失效/,
  );
});

test("a file changed after inspection is refused", async (t) => {
  const { root, service } = await fixture(t);
  const folder = await modFolder(root);
  const result = await service.inspect(folder);
  const file = path.join(folder, "descriptor.mod");
  const stat = await fs.stat(file);
  await fs.writeFile(file, (await fs.readFile(file, "utf8")) + "\n");
  await fs.utimes(file, stat.atime, new Date(stat.mtimeMs + 5000));
  await assert.rejects(
    () => service.commit({ token: result.token, name: "改过的" }),
    /发生变化/,
  );
});

test("committing a project creates it at the folder and undo removes it", async (t) => {
  const { root, service, created, removed } = await fixture(t);
  const folder = await modFolder(root);
  const result = await service.inspect(folder);
  const committed = await service.commit({ token: result.token, name: "导入的名字" });
  assert.equal(committed.kind, "project");
  assert.equal(committed.modId, "local:ironclad_project_project-1.mod");
  assert.equal(created[0].name, "导入的名字");
  assert.equal(created[0].sourcePath, folder);
  await service.undo(committed.undoToken);
  assert.deepEqual(removed, ["project-1"]);
});

test("a playset JSON reports installed and missing members", async (t) => {
  const { root, service } = await fixture(t);
  const file = path.join(root, "playset.json");
  await fs.writeFile(
    file,
    JSON.stringify({
      document: {
        game: "hoi4",
        name: "朋友的组合",
        mods: [
          { displayName: "Kaiserreich", enabled: true, position: 0, steamId: "1" },
          { displayName: "未订阅的", enabled: true, position: 1, steamId: "2" },
        ],
      },
    }),
  );
  const result = await service.inspect(file);
  assert.equal(result.kind, "playset");
  assert.equal(result.playset.format, "ironclad");
  assert.equal(result.playset.mods.total, 2);
  assert.equal(result.playset.mods.installed, 1);
  assert.deepEqual(result.playset.mods.missing, [{ name: "未订阅的" }]);
});

test("an unreadable JSON is refused with a message, not a crash", async (t) => {
  const { root, service } = await fixture(t);
  const file = path.join(root, "broken.json");
  await fs.writeFile(file, "{ not json");
  await assert.rejects(() => service.inspect(file), /不是能识别的播放集文件/);
});

test("a save reports its header and binds on commit", async (t) => {
  const { root, userData, service } = await fixture(t);
  const file = path.join(root, "China.hoi4");
  await fs.writeFile(file, 'HOI4txt\nplayer="CHI"\ndate="1936.1.1"\n');
  const result = await service.inspect(file);
  assert.equal(result.kind, "save");
  assert.equal(result.save.insideSaveGames, false);
  const committed = await service.commit({ token: result.token, name: "中国战役" });
  assert.equal(committed.kind, "save");
  assert.ok(committed.copiedSave.startsWith(path.join(userData, "save games")));
  assert.equal(await fs.readFile(committed.copiedSave, "utf8"), 'HOI4txt\nplayer="CHI"\ndate="1936.1.1"\n');
});

test("a save outside save games is copied in, and undo removes the copy", async (t) => {
  const { root, service } = await fixture(t);
  const file = path.join(root, "France.hoi4");
  await fs.writeFile(file, 'HOI4txt\nplayer="FRA"\ndate="1936.1.1"\n');
  const result = await service.inspect(file);
  assert.equal(result.save.insideSaveGames, false);
  assert.equal(result.save.renamedTo, null);
  const committed = await service.commit({ token: result.token, name: "法国战役" });
  await service.undo(committed.undoToken);
  assert.equal(await fs.stat(committed.copiedSave).then(() => true, () => false), false);
});

test("a copy that collides with an existing save reports the renamed target", async (t) => {
  const { root, userData, service } = await fixture(t);
  const file = path.join(root, "France.hoi4");
  await fs.writeFile(file, 'HOI4txt\nplayer="FRA"\ndate="1936.1.1"\n');
  await fs.mkdir(path.join(userData, "save games"), { recursive: true });
  await fs.writeFile(path.join(userData, "save games", "France.hoi4"), "old");
  const result = await service.inspect(file);
  assert.equal(result.save.renamedTo, "France_1.hoi4");
});
