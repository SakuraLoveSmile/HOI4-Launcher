"use strict";

// docs/mod-repository.md 5.3: the launcher's download library is scanned as one
// more Workshop root. Its copy wins over Steam's; a descriptor the user wrote for
// another folder keeps its place; launches point the managed descriptor at it.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { EventEmitter } = require("node:events");
const { createLauncherService } = require("../electron/launcher-service.cjs");

async function fixture(t) {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "ironclad-library-scan-"),
  );
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const documents = path.join(root, "Documents");
  const userData = path.join(
    documents,
    "Paradox Interactive",
    "Hearts of Iron IV",
  );
  const steam = path.join(root, "Steam");
  const game = path.join(steam, "steamapps", "common", "Hearts of Iron IV");
  const downloads = path.join(root, "IRONCLAD 下载库", "394360");
  const write = async (target, text) => {
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, text);
    return target;
  };
  await write(
    path.join(steam, "steamapps", "appmanifest_394360.acf"),
    '"AppState" { "appid" "394360" "installdir" "Hearts of Iron IV" }',
  );
  await write(path.join(game, "hoi4.exe"), "never run");
  await write(
    path.join(game, "launcher-settings.json"),
    JSON.stringify({ rawVersion: "1.17.1" }),
  );
  const steamItem = (id, name) =>
    write(
      path.join(
        steam,
        "steamapps",
        "workshop",
        "content",
        "394360",
        id,
        "descriptor.mod",
      ),
      `name="${name}"\nsupported_version="1.17.*"\n`,
    );
  const libraryItem = (id, name) =>
    write(
      path.join(downloads, id, "descriptor.mod"),
      `name="${name}"\nsupported_version="1.17.*"\n`,
    );
  const calls = [];
  const libraryState = { available: true };
  const service = createLauncherService({
    settingsPath: path.join(root, "launcher", "settings.json"),
    documentsPath: documents,
    steamRoots: [steam],
    spawnProcess: (executable, args) => {
      calls.push({ executable, args });
      const child = new EventEmitter();
      child.pid = 1;
      child.unref = () => queueMicrotask(() => child.emit("exit", 0));
      process.nextTick(() => child.emit("spawn"));
      return child;
    },
    getDownloadLibrary: async () => {
      if (!libraryState.available) throw new Error("library unavailable");
      return { contentRoot: downloads, items: new Map() };
    },
  });
  return {
    root,
    userData,
    steam,
    downloads,
    write,
    steamItem,
    libraryItem,
    service,
    calls,
    libraryState,
  };
}

const byId = (state, id) => state.mods.find((mod) => mod.id === id);

test("library copies win over Steam's and say when Steam also has one", async (t) => {
  const f = await fixture(t);
  await f.steamItem("123", "Steam copy");
  await f.libraryItem("123", "Library copy");
  await f.libraryItem("456", "Only in library");
  await f.steamItem("789", "Only in Steam");
  const state = await f.service.getState();
  const both = byId(state, "workshop:123");
  assert.equal(both.name, "Library copy");
  assert.equal(both.origin, "library");
  assert.equal(both.steamCopy, true);
  assert.equal(both.contentPath, path.join(f.downloads, "123"));
  assert.equal(both.source, "workshop");
  assert.equal(both.canDelete, true);
  assert.deepEqual(
    [byId(state, "workshop:456").origin, byId(state, "workshop:456").steamCopy],
    ["library", false],
  );
  assert.equal(byId(state, "workshop:789").origin, undefined);
  assert.equal(state.mods.filter((mod) => mod.id === "workshop:123").length, 1);

  // An unreadable library only hides its own entries.
  f.libraryState.available = false;
  const fallback = await f.service.getState();
  assert.equal(byId(fallback, "workshop:123").name, "Steam copy");
  assert.equal(byId(fallback, "workshop:456"), undefined);
});

test("a Paradox descriptor for Steam's folder yields, a user's own folder does not", async (t) => {
  const f = await fixture(t);
  const steamFolder = path.dirname(await f.steamItem("123", "Steam copy"));
  await f.libraryItem("123", "Library copy");
  await f.write(
    path.join(f.userData, "mod", "ugc_123.mod"),
    `name="Paradox launcher entry"\npath="${steamFolder.replace(/\\/g, "/")}"\nremote_file_id="123"\n`,
  );
  const devFolder = path.join(f.root, "my dev copy");
  await f.write(path.join(devFolder, "descriptor.mod"), 'name="My dev copy"\n');
  await f.write(
    path.join(f.userData, "mod", "dev.mod"),
    `name="My dev copy"\npath="${devFolder.replace(/\\/g, "/")}"\nremote_file_id="555"\n`,
  );
  await f.libraryItem("555", "Library 555");
  const state = await f.service.getState();
  assert.equal(byId(state, "workshop:123").origin, "library");
  assert.equal(byId(state, "workshop:123").steamCopy, true);
  assert.equal(byId(state, "workshop:555").name, "My dev copy");
  assert.equal(byId(state, "workshop:555").origin, undefined);
});

test("launching a library item writes a managed descriptor that points into the library", async (t) => {
  const f = await fixture(t);
  await f.steamItem("123", "Steam copy");
  await f.libraryItem("123", "Library copy");
  await f.service.saveSettings({
    playsets: [{ id: "default", name: "Default", modIds: ["workshop:123"] }],
  });
  await f.service.launchGame();
  const descriptor = await fs.readFile(
    path.join(f.userData, "mod", "ironclad_ugc_123.mod"),
    "utf8",
  );
  assert.match(descriptor, /^# Managed by IRONCLAD\.\n/);
  const written = /^path="(.*)"$/m.exec(descriptor)?.[1];
  assert.equal(path.resolve(written), path.join(f.downloads, "123"));
  assert.match(descriptor, /remote_file_id="123"/);
  const load = JSON.parse(
    await fs.readFile(path.join(f.userData, "dlc_load.json"), "utf8"),
  );
  assert.deepEqual(load.enabled_mods, ["mod/ironclad_ugc_123.mod"]);
  assert.equal(f.calls.length, 1);

  // With the library copy gone, the next launch rewrites the same file for Steam's.
  await fs.rm(path.join(f.downloads, "123"), { recursive: true });
  await f.service.launchGame();
  const after = await fs.readFile(
    path.join(f.userData, "mod", "ironclad_ugc_123.mod"),
    "utf8",
  );
  assert.equal(
    path.resolve(/^path="(.*)"$/m.exec(after)?.[1]),
    path.join(f.steam, "steamapps", "workshop", "content", "394360", "123"),
  );
});
