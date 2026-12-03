"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

const { createLaunchRecords, MAX_RECORDS } = require("../electron/launch-records.cjs");

async function directory(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ironclad-launch-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return root;
}

const record = (extra = {}) => ({
  purpose: "play",
  instanceId: "default",
  instanceName: "默认版本",
  gameVersion: "1.19.5.0",
  playsetId: "mine",
  playsetName: "自用",
  members: [
    { id: "a", name: "Alpha", source: "workshop", enabled: true, stamp: "fs:1:2:3" },
    { id: "b", name: "Beta", source: "workshop", enabled: false, stamp: "fs:4:5:6" },
  ],
  dlcIds: ["d1"],
  launchMode: "normal",
  startedAt: "2026-01-01T00:00:00.000Z",
  ...extra,
});

test("a record is written, listed newest first, and filtered", async (t) => {
  const records = createLaunchRecords({ storageDirectory: await directory(t) });
  await records.append(record({ playsetId: "one" }));
  await records.append(record({ playsetId: "two" }));
  assert.deepEqual(
    (await records.list()).map((item) => item.playsetId),
    ["two", "one"],
  );
  assert.deepEqual(
    (await records.list({ playsetId: "one" })).map((item) => item.playsetId),
    ["one"],
  );
  assert.equal((await records.list({ limit: 1 })).length, 1);
});

test("a record keeps the fields the change view needs", async (t) => {
  const records = createLaunchRecords({ storageDirectory: await directory(t) });
  const saved = await records.append(record({ campaignId: "c1" }));
  assert.equal(saved.schemaVersion, 1);
  assert.equal(saved.exit.status, "running");
  assert.deepEqual(saved.members[0], {
    id: "a",
    name: "Alpha",
    source: "workshop",
    remoteId: null,
    projectId: null,
    enabled: true,
    stamp: "fs:1:2:3",
    updatedAt: null,
  });
  assert.equal(saved.campaignId, "c1");
});

test("the baseline skips triage probes and other playsets", async (t) => {
  const records = createLaunchRecords({ storageDirectory: await directory(t) });
  await records.append(record({ playsetId: "other" }));
  await records.append(record({ purpose: "triage", triageId: "t1" }));
  await records.append(record({ playsetId: "mine" }));
  const baseline = await records.baseline({ instanceId: "default", playsetId: "mine" });
  assert.equal(baseline.playsetId, "mine");
  assert.equal(baseline.purpose, "play");
  assert.equal(await records.baseline({ playsetId: "missing" }), null);
});

test("the exit code is stored on the record", async (t) => {
  const records = createLaunchRecords({ storageDirectory: await directory(t) });
  const saved = await records.append(record());
  const updated = await records.update(saved.id, {
    exit: { status: "exited", code: 3, crashed: true },
    exitedAt: "2026-01-01T01:00:00.000Z",
  });
  assert.equal(updated.exit.code, 3);
  assert.equal(updated.exit.crashed, true);
  assert.equal(updated.exitedAt, "2026-01-01T01:00:00.000Z");
});

test("records left running are settled to unknown on the next start", async (t) => {
  const root = await directory(t);
  const first = createLaunchRecords({ storageDirectory: root });
  await first.append(record());
  const second = createLaunchRecords({ storageDirectory: root });
  assert.equal(await second.settleRunning(), 1);
  const [saved] = await second.list();
  assert.equal(saved.exit.status, "unknown");
  // A live process is left alone.
  await second.append(record());
  assert.equal(await second.settleRunning({ alive: (item) => item.playsetId === "mine" }), 0);
});

test("a corrupt file is renamed and kept as evidence", async (t) => {
  const root = await directory(t);
  const records = createLaunchRecords({ storageDirectory: root });
  const file = records.file;
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, "{not json", "utf8");
  const reopened = createLaunchRecords({ storageDirectory: root });
  assert.deepEqual(await reopened.list(), []);
  assert.match(reopened.warning(), /损坏/);
  const entries = await fs.readdir(path.dirname(file));
  assert.ok(entries.some((name) => name.startsWith("records.corrupt-")));
});

test("the oldest records fall off beyond the cap", async (t) => {
  const records = createLaunchRecords({ storageDirectory: await directory(t) });
  for (let index = 0; index < MAX_RECORDS + 5; index += 1)
    await records.append(record({ playsetName: "p" + index }));
  const all = await records.list({ limit: 200 });
  assert.equal(all.length, 200);
  assert.equal(all[0].playsetName, "p" + (MAX_RECORDS + 4));
});
