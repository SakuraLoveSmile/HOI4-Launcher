"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { EventEmitter } = require("node:events");
const { createLauncherService } = require("../electron/launcher-service.cjs");

// Every launch that changes a file leaves a timestamped `.ironclad-backup-*` next to
// it, and nothing ever removed them. Measured in round 33: four launches produced four
// extra files, and the real machine had already accumulated 13 in the game's documents
// directory. The backups are a hand-restore convenience, so the newest handful is
// enough — the rest is unbounded clutter in a directory the game itself owns.
async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ironclad-r33-test-"));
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
  await fs.writeFile(path.join(game, "hoi4.exe"), "fixture; never execute");
  await fs.writeFile(
    path.join(game, "launcher-settings.json"),
    '{"rawVersion":"1.19.5.0"}',
  );
  await fs.writeFile(
    path.join(userData, "pdx_settings.txt"),
    '"Graphics"={\r\n\t"display_mode"={\r\n\t\tvalue="fullscreen"\r\n\t\tversion=0\r\n\t}\r\n}\r\n',
  );
  const children = [];
  const service = createLauncherService({
    settingsPath,
    documentsPath: documents,
    steamRoots: [],
    processProbe: async () => null,
    spawnProcess: () => {
      const child = new EventEmitter();
      child.pid = 1;
      child.unref = () => {};
      children.push(child);
      setImmediate(() => child.emit("spawn"));
      return child;
    },
  });
  await service.saveSettings({
    gameDirectory: game,
    activePlaysetId: "default",
    playsets: [{ id: "default", name: "默认", modOrder: [], modIds: [] }],
  });
  return { root, userData, service, children };
}

const backups = async (userData) =>
  (await fs.readdir(userData)).filter((name) =>
    name.includes("ironclad-backup"),
  );

test("repeated launches keep the backup count bounded", async () => {
  const { root, userData, service, children } = await fixture();
  try {
    const counts = [];
    for (let round = 1; round <= 9; round += 1) {
      await service.saveSettings({
        gameOptions: { display_mode: round % 2 ? "windowed" : "fullscreen" },
      });
      await service.launchGame();
      children[children.length - 1].emit("exit", 0);
      await new Promise((resolve) => setTimeout(resolve, 60));
      counts.push((await backups(userData)).length);
    }
    // The cap is 5; the first few launches are below it, after that it must hold.
    assert.ok(
      counts.every((count) => count <= 5),
      `backup count grew past the cap: ${counts.join(",")}`,
    );
    assert.equal(counts.at(-1), 5);
    // The surviving backups are the newest ones: their contents must still be real.
    const remaining = await backups(userData);
    for (const name of remaining) {
      const text = await fs.readFile(path.join(userData, name), "utf8");
      assert.match(text, /display_mode/);
    }
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("a launch that changes nothing leaves no new backup", async () => {
  const { root, userData, service, children } = await fixture();
  try {
    await service.launchGame();
    children.at(-1).emit("exit", 0);
    await new Promise((resolve) => setTimeout(resolve, 60));
    const first = (await backups(userData)).length;
    // The files are already correct: a second launch must not touch them.
    await service.launchGame();
    children.at(-1).emit("exit", 0);
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.equal((await backups(userData)).length, first);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
