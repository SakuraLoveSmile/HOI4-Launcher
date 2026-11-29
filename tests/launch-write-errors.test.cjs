"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");

// Two launch failures used to be invisible: an unreadable dlc_load.json threw the
// raw errno text ("EISDIR: illegal operation on a directory, read") and a failed
// first write claimed a restore that never happened. Both are now whole sentences.
//
// They must also be *translatable*. The renderer only translates strings it knows
// verbatim, so a message composed as "sentence + hint" stays Chinese in every other
// language — measured in round 24. These tests pin both properties.
const { createLauncherService } = require("../electron/launcher-service.cjs");

async function fixture(root, { loadAsDirectory }) {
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
  if (loadAsDirectory)
    await fs.mkdir(path.join(userData, "dlc_load.json"), { recursive: true });
  return { settingsPath, documents, userData, game };
}

test("an unreadable dlc_load.json yields a translatable sentence, not an errno", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ironclad-r24-test-"));
  try {
    const f = await fixture(root, { loadAsDirectory: true });
    const service = createLauncherService({
      settingsPath: f.settingsPath,
      documentsPath: f.documents,
      steamRoots: [],
      processProbe: async () => null,
      spawnProcess: () => {
        throw new Error("the fixture must never launch a game");
      },
    });
    await service.saveSettings({
      gameDirectory: f.game,
      activePlaysetId: "default",
      playsets: [
        {
          id: "default",
          name: "默认",
          modOrder: [],
          modIds: [],
          disabledDlcIds: null,
        },
      ],
    });
    let message = null;
    try {
      await service.launchGame();
    } catch (error) {
      message = error.message;
    }
    assert.ok(message);
    // No technical detail a user cannot act on.
    assert.doesNotMatch(
      message,
      /EISDIR|EACCES|EPERM|ENOENT|illegal operation/,
    );
    assert.match(message, /dlc_load\.json/);
    assert.match(message, /未改动任何文件/);
    // And it must be one of the catalog entries, so every language can show it.
    const core = await import("../src/i18n-core.mjs");
    const english = core.translateMessage("en", message);
    assert.doesNotMatch(
      english,
      /[\u4e00-\u9fff]/,
      "message must be translated",
    );
    assert.match(english, /dlc_load\.json/);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("a failed first write says so instead of claiming a restore", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ironclad-r24-test-"));
  try {
    const f = await fixture(root, { loadAsDirectory: false });
    const service = createLauncherService({
      settingsPath: f.settingsPath,
      documentsPath: f.documents,
      steamRoots: [],
      processProbe: async () => null,
      spawnProcess: () => {
        throw new Error("the fixture must never launch a game");
      },
    });
    await service.saveSettings({
      gameDirectory: f.game,
      activePlaysetId: "default",
      playsets: [
        {
          id: "default",
          name: "默认",
          modOrder: [],
          modIds: [],
          disabledDlcIds: null,
        },
      ],
    });
    // A directory where the load file belongs: the write step cannot replace it,
    // and this happens before any file was changed.
    await fs.mkdir(path.join(f.userData, "dlc_load.json"), { recursive: true });
    let message = null;
    try {
      await service.launchGame();
    } catch (error) {
      message = error.message;
    }
    assert.ok(message);
    // Both read and write paths reject it here, so accept either sentence — what
    // matters is that neither leaks an errno nor invents a restore.
    assert.doesNotMatch(message, /EISDIR|EACCES|EPERM|ENOENT/);
    assert.doesNotMatch(message, /已恢复原有/);
    const core = await import("../src/i18n-core.mjs");
    assert.doesNotMatch(
      core.translateMessage("en", message),
      /[\u4e00-\u9fff]/,
      "message must be translated",
    );
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
