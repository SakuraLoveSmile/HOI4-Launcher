"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { createHash, randomUUID } = require("node:crypto");
const { createLauncherUpdater } = require("../electron/launcher-updater.cjs");

// Round 51 measured that the launcher's update cache was never pruned: three separate
// runs sharing one cache left 9 files and 3,160,365 bytes, and every install attempt also
// left `<id>.json`/`<id>.ps1` (and a 111 MB staged `.ironclad-update-<id>.exe` beside the
// program on failure). A real installer is ~111 MB, so the cache could pin hundreds of
// megabytes permanently.
const BODY = Buffer.alloc(64 * 1024, 7);
const DIGEST = createHash("sha256").update(BODY).digest("hex");

function fetchFixture() {
  return async (url) => {
    if (String(url).includes("api.github.com")) {
      return new Response(
        JSON.stringify({
          tag_name: "v9.9.9",
          draft: false,
          prerelease: false,
          html_url:
            "https://github.com/SakuraLoveSmile/HOI4-Launcher/releases/tag/v9.9.9",
          assets: [
            {
              name: "IRONCLAD-9.9.9-portable.exe",
              size: BODY.length,
              digest: `sha256:${DIGEST}`,
              browser_download_url:
                "https://github.com/SakuraLoveSmile/HOI4-Launcher/releases/download/v9.9.9/IRONCLAD-9.9.9-portable.exe",
            },
          ],
        }),
        { status: 200 },
      );
    }
    return new Response(BODY, {
      status: 200,
      headers: { "content-length": String(BODY.length) },
    });
  };
}

function fakeSpawn() {
  const { EventEmitter } = require("node:events");
  const child = new EventEmitter();
  child.unref = () => {};
  setImmediate(() => child.emit("spawn"));
  return child;
}

async function fixture(t, { clockSkew = 0 } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ironclad-r51-test-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const storageDirectory = path.join(root, "updates");
  const portableExecutable = path.join(root, "IRONCLAD.exe");
  await fs.writeFile(portableExecutable, "old-binary");
  const make = () =>
    createLauncherUpdater({
      currentVersion: "0.30.0",
      storageDirectory,
      portableExecutable,
      isPackaged: true,
      platform: "win32",
      fetchImpl: fetchFixture(),
      spawnProcess: fakeSpawn,
      beforeInstall: async () => {},
      now: () => Date.now() + clockSkew,
    });
  return { root, storageDirectory, portableExecutable, make };
}

async function kinds(directory) {
  const names = await fs.readdir(directory).catch(() => []);
  const byKind = {};
  for (const name of names) {
    const ext = name.split(".").pop();
    byKind[ext] = (byKind[ext] || 0) + 1;
  }
  return { names, byKind };
}

test("repeated runs no longer accumulate downloaded installers", async (t) => {
  const f = await fixture(t);
  const history = [];
  for (let run = 1; run <= 6; run += 1) {
    const updater = f.make();
    await updater.check();
    await updater.download();
    await updater.install().catch(() => {});
    const counts = await kinds(f.storageDirectory);
    history.push({ run, ...counts.byKind });
  }
  // Exactly one downloaded installer is ever kept, no matter how many runs happen.
  assert.ok(
    history.every((entry) => (entry.exe || 0) <= 1),
    `at most one .exe at a time, got ${JSON.stringify(history)}`,
  );
  // The bookkeeping files are bounded too (three newest attempts).
  const final = await kinds(f.storageDirectory);
  // Bookkeeping is bounded by the three kept attempts plus the live download receipt.
  assert.ok((final.byKind.json || 0) <= 6, `json ${final.byKind.json}`);
  assert.ok((final.byKind.ps1 || 0) <= 4, `ps1 ${final.byKind.ps1}`);
  // And the counts stop growing entirely after the cache reaches steady state.
  const lastThree = history.slice(-3).map((entry) => ({
    exe: entry.exe || 0,
    json: entry.json || 0,
    ps1: entry.ps1 || 0,
  }));
  assert.deepEqual(lastThree[0], lastThree[1]);
  assert.deepEqual(lastThree[1], lastThree[2]);
});

test("a partial .download temporary is reclaimed", async (t) => {
  const f = await fixture(t);
  await fs.mkdir(f.storageDirectory, { recursive: true });
  const partial = path.join(f.storageDirectory, `${randomUUID()}.download`);
  await fs.writeFile(partial, "incomplete");
  const updater = f.make();
  await updater.check();
  await assert.rejects(fs.stat(partial));
});

test("unknown files in the cache are left alone", async (t) => {
  const f = await fixture(t);
  await fs.mkdir(f.storageDirectory, { recursive: true });
  const stranger = path.join(f.storageDirectory, "do-not-touch.txt");
  await fs.writeFile(stranger, "keep me");
  const updater = f.make();
  await updater.check();
  assert.equal(await fs.readFile(stranger, "utf8"), "keep me");
});

test("an old staged installer is removed, a fresh one is respected", async (t) => {
  // No skew: the fake clock reads the same wall time the files are stamped with, so the
  // three-hour-old file is removed and the just-written one survives.
  const f = await fixture(t);
  const fresh = path.join(f.root, `.ironclad-update-${randomUUID()}.exe`);
  const old = path.join(f.root, `.ironclad-update-${randomUUID()}.exe`);
  await fs.writeFile(fresh, "fresh");
  await fs.writeFile(old, "old");
  const past = new Date(Date.now() - 3 * 60 * 60 * 1000);
  await fs.utimes(old, past, past);
  const updater = f.make();
  await updater.check();
  await assert.rejects(fs.stat(old));
  assert.equal(await fs.readFile(fresh, "utf8"), "fresh");
});

test("a startup prune reclaims historical installers without a check", async (t) => {
  const f = await fixture(t);
  await fs.mkdir(f.storageDirectory, { recursive: true });
  const staleName = `${randomUUID()}.exe`;
  const stale = path.join(f.storageDirectory, staleName);
  await fs.writeFile(stale, BODY);
  await fs.writeFile(
    path.join(f.storageDirectory, `${staleName.slice(0, -4)}.json`),
    JSON.stringify({
      schemaVersion: 1,
      role: "downloaded-installer",
      file: staleName,
      size: BODY.length,
      sha256: DIGEST,
    }),
  );
  const updater = f.make();
  await updater.prune();
  await assert.rejects(fs.stat(stale));
  // And it never interferes with a live operation.
  await updater.check();
  await updater.download();
  assert.equal(updater.getState().status, "ready");
});

test("a verified download is still discarded by the next check", async (t) => {
  const f = await fixture(t);
  const updater = f.make();
  await updater.check();
  await updater.download();
  assert.equal(updater.getState().status, "ready");
  const after = await kinds(f.storageDirectory);
  assert.equal(after.byKind.exe, 1, "the verified installer is on disk");
  await updater.check();
  const cleared = await kinds(f.storageDirectory);
  assert.equal(cleared.byKind.exe || 0, 0, "and the next check removes it");
});
