"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const {
  FOLDER_KEYS,
  resolveSystemFolder,
  readGameLogSummary,
  runtimeInfo,
} = require("../electron/system-folders.cjs");
const { createLauncherService } = require("../electron/launcher-service.cjs");

async function root(t) {
  const directory = await fs.mkdtemp(
    path.join(os.tmpdir(), "ironclad-system-"),
  );
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  return directory;
}

test("only the documented folder keys are accepted and paths are resolved, never created", async (t) => {
  const base = await root(t);
  const userData = path.join(base, "用户目录");
  await fs.mkdir(userData, { recursive: true });
  const paths = {
    userData,
    settings: path.join(base, "launcher"),
    localMods: path.join(userData, "mod"),
    gameLogs: path.join(userData, "logs"),
    workshopContent: null,
  };
  assert.deepEqual(FOLDER_KEYS, [
    "userData",
    "localMods",
    "gameLogs",
    "workshopContent",
    "settings",
  ]);
  assert.equal(
    await resolveSystemFolder("userData", paths),
    path.resolve(userData),
  );
  await assert.rejects(resolveSystemFolder("localMods", paths), /目录不存在：/);
  await assert.rejects(resolveSystemFolder("settings", paths), /目录不存在：/);
  assert.equal(
    await fs
      .stat(path.join(base, "launcher"))
      .then(() => true)
      .catch(() => false),
    false,
    "opening a missing folder must not create it",
  );
  await assert.rejects(
    resolveSystemFolder("workshopContent", paths),
    /目录不存在：/,
  );
  await assert.rejects(resolveSystemFolder("elsewhere", paths), /不支持的目录/);
  await assert.rejects(resolveSystemFolder("userData", null), /目录不存在：/);
});

test("a file where a folder is expected is rejected instead of opened", async (t) => {
  const base = await root(t);
  const file = path.join(base, "settings.json");
  await fs.writeFile(file, "{}");
  await assert.rejects(
    resolveSystemFolder("settings", { settings: file }),
    /目录不存在：/,
  );
});

test("the game log summary names the newest .log file and reads no contents", async (t) => {
  const base = await root(t);
  const logs = path.join(base, "logs");
  await fs.mkdir(logs, { recursive: true });
  await fs.writeFile(path.join(logs, "error.log"), "first");
  await fs.utimes(path.join(logs, "error.log"), new Date(1000), new Date(1000));
  await fs.writeFile(path.join(logs, "game.log"), "second");
  await fs.utimes(path.join(logs, "game.log"), new Date(5000), new Date(5000));
  await fs.writeFile(path.join(logs, "notes.txt"), "ignored");
  const summary = await readGameLogSummary(logs);
  assert.equal(summary.latest.name, "game.log");
  assert.equal(summary.latest.modifiedAt, 5000);
  assert.deepEqual(await readGameLogSummary(path.join(base, "absent")), {
    latest: null,
  });
  assert.deepEqual(await readGameLogSummary(""), { latest: null });
  const empty = path.join(base, "empty");
  await fs.mkdir(empty);
  assert.deepEqual(await readGameLogSummary(empty), { latest: null });
});

test("runtime info is bounded to the documented fields", () => {
  assert.deepEqual(
    runtimeInfo({
      packaged: false,
      platform: "browser",
      version: "0.32.0",
      workArea: { width: 1320.4, height: 900.6 },
    }),
    {
      packaged: false,
      platform: "browser",
      version: "0.32.0",
      workArea: { width: 1320, height: 901 },
    },
  );
  assert.deepEqual(runtimeInfo(), {
    packaged: false,
    platform: process.platform,
    version: "",
    workArea: { width: 0, height: 0 },
  });
});

test("state paths expose the local mod, log and workshop folders without creating them", async (t) => {
  const base = await root(t);
  const documents = path.join(base, "documents");
  const library = path.join(base, "library");
  const workshop = path.join(
    library,
    "steamapps",
    "workshop",
    "content",
    "394360",
  );
  await fs.mkdir(workshop, { recursive: true });
  await fs.mkdir(
    path.join(library, "steamapps", "common", "Hearts of Iron IV"),
    {
      recursive: true,
    },
  );
  const service = createLauncherService({
    settingsPath: path.join(base, "launcher", "settings.json"),
    documentsPath: documents,
    steamRoots: [path.join(base, "empty-steam"), library],
    spawnProcess: () => {
      throw new Error("not used");
    },
  });
  const state = await service.getState();
  const userData = path.join(
    documents,
    "Paradox Interactive",
    "Hearts of Iron IV",
  );
  assert.equal(state.paths.localMods, path.join(userData, "mod"));
  assert.equal(state.paths.gameLogs, path.join(userData, "logs"));
  assert.equal(
    state.paths.settings,
    path.join(base, "launcher", "settings.json"),
  );
  assert.equal(state.paths.workshopContent, workshop);
  assert.equal(
    await fs
      .stat(state.paths.gameLogs)
      .then(() => true)
      .catch(() => false),
    false,
    "reporting a path must not create the folder",
  );

  const withoutLibrary = createLauncherService({
    settingsPath: path.join(base, "other", "settings.json"),
    documentsPath: documents,
    steamRoots: [path.join(base, "empty-steam")],
    spawnProcess: () => {
      throw new Error("not used");
    },
  });
  assert.equal((await withoutLibrary.getState()).paths.workshopContent, null);
});
