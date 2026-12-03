"use strict";

// Save header discovery (contract 7.1). Only the first 64 KiB are read and only text
// saves expose anything: a binary or compressed save must come back as null instead of
// a guess, because the page shows the file name in that case.

const test = require("node:test");
const assert = require("node:assert/strict");

const { parseSaveHeader, HEADER_BYTES } = require("../electron/campaigns.cjs");

const textSave = (extra = "") =>
  [
    "HOI4txt",
    "version=\"Palewind\"",
    "date=\"1939.8.25\"",
    "player=\"GER\"",
    "mods={",
    '\t"Kaiserreich"={',
    '\t\t"path"=\"mod/kaiserreich\"',
    "\t}",
    '\t"Road to 56"={',
    "\t}",
    "}",
    extra,
  ].join("\n");

test("a text save exposes country, date, version and the mod list", () => {
  const header = parseSaveHeader(textSave());
  assert.equal(header.player, "GER");
  assert.equal(header.date, "1939.8.25");
  assert.equal(header.version, "Palewind");
  assert.deepEqual(header.mods, ["Kaiserreich", "Road to 56"]);
});

test("a save without a mod list still parses", () => {
  const header = parseSaveHeader('HOI4txt\ndate="1936.1.1"\nplayer="SOV"\n');
  assert.deepEqual(header.mods, []);
  assert.equal(header.player, "SOV");
});

test("binary and compressed saves are null, never a guess", () => {
  assert.equal(parseSaveHeader("PK\u0003\u0004binary"), null);
  assert.equal(parseSaveHeader("\u0000\u0001\u0002"), null);
  assert.equal(parseSaveHeader(""), null);
  assert.equal(parseSaveHeader(null), null);
});

test("a binary save that merely contains the marker later is still null", () => {
  assert.equal(parseSaveHeader("\u0000HOI4txt"), null);
});

test("the mod list is capped so a 400-mod save cannot flood the header", () => {
  const lines = ["HOI4txt", "player=\"GER\"", "mods={"];
  for (let index = 0; index < 600; index += 1)
    lines.push('\t"Mod ' + index + '"={', "\t}");
  lines.push("}");
  const header = parseSaveHeader(lines.join("\n"));
  assert.equal(header.mods.length, 500);
});

test("the header read is bounded", () => {
  assert.equal(HEADER_BYTES, 64 * 1024);
});

// --- discovery through the service -----------------------------------------

const fsSync = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createCampaignService } = require("../electron/campaigns.cjs");

async function fixture(t) {
  const root = await fsSync.mkdtemp(path.join(os.tmpdir(), "ironclad-discover-"));
  t.after(() => fsSync.rm(root, { recursive: true, force: true }));
  const user = path.join(root, "user");
  const saves = path.join(user, "save games");
  await fsSync.mkdir(saves, { recursive: true });
  const state = {
    settings: {
      activeGameInstanceId: "default",
      gameInstances: [{ id: "default", name: "默认版本" }],
      activePlaysetId: "a",
      playsets: [
        {
          id: "a",
          name: "组合",
          modIds: [],
          modOrder: [],
          modReferences: [],
          disabledDlcIds: null,
          unmappedDlcIds: [],
        },
      ],
      gameOptions: {},
      launchMode: "normal",
    },
    game: { found: true, version: "1.19.4", directory: root },
    paths: { userData: user },
    mods: [],
    dlc: { items: [], disabledIds: [] },
    launchStatus: { running: false },
  };
  const service = createCampaignService({
    storageDirectory: path.join(root, "storage"),
    launcher: { getState: async () => state },
    isGameRunning: async () => false,
  });
  return { root, saves, state, service };
}

async function writeSave(saves, name, content, when) {
  const target = path.join(saves, name);
  await fsSync.writeFile(target, content);
  const stamp = new Date(when);
  await fsSync.utimes(target, stamp, stamp);
  return target;
}

const text = (player, date) =>
  'HOI4txt\nplayer="' + player + '"\ndate="' + date + '"\nversion="1.19.4"\n';

test("discovery lists the newest six unbound saves with their totals", async (t) => {
  const { saves, service } = await fixture(t);
  for (let index = 0; index < 8; index += 1)
    await writeSave(
      saves,
      "Save " + index + ".hoi4",
      text(index % 2 ? "GER" : "SOV", "1939." + (index + 1) + ".1"),
      Date.UTC(2026, 0, index + 1),
    );
  await writeSave(saves, "notes.txt", "not a save", Date.UTC(2026, 0, 20));
  const result = await service.discover();
  assert.equal(result.total, 8);
  assert.equal(result.items.length, 6);
  assert.deepEqual(
    result.items.map((item) => item.filename),
    ["Save 7.hoi4", "Save 6.hoi4", "Save 5.hoi4", "Save 4.hoi4", "Save 3.hoi4", "Save 2.hoi4"],
  );
  // Save 7 is index 7, which the fixture writes as GER.
  assert.equal(result.items[0].header.player, "GER");
  assert.equal(result.items[0].header.date, "1939.8.1");
});

test("a binary save appears without a header instead of guessing", async (t) => {
  const { saves, service } = await fixture(t);
  await writeSave(saves, "Ironman.hoi4", "\u0000\u0001PKbinary", Date.UTC(2026, 0, 5));
  const result = await service.discover();
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].header, null);
});

test("dismissing hides a save from later discoveries", async (t) => {
  const { saves, service } = await fixture(t);
  await writeSave(saves, "One.hoi4", text("GER", "1939.1.1"), Date.UTC(2026, 0, 2));
  await writeSave(saves, "Two.hoi4", text("SOV", "1939.2.1"), Date.UTC(2026, 0, 3));
  assert.equal((await service.discover()).total, 2);
  const dismissed = await service.dismiss({ filenames: ["One.hoi4"] });
  assert.deepEqual(dismissed.dismissed, ["One.hoi4"]);
  const after = await service.discover();
  assert.equal(after.total, 1);
  assert.equal(after.items[0].filename, "Two.hoi4");
});

test("binding a discovered file skips the file dialog and hides it afterwards", async (t) => {
  const { saves, service } = await fixture(t);
  await writeSave(saves, "One.hoi4", text("GER", "1939.1.1"), Date.UTC(2026, 0, 2));
  const record = await service.bindFile({ filename: "One.hoi4" });
  assert.equal(record.filename, "One.hoi4");
  assert.equal((await service.discover()).total, 0);
});

test("binding rejects a path outside this instance's save directory", async (t) => {
  const { service } = await fixture(t);
  await assert.rejects(() => service.bindFile({ filename: "../escape.hoi4" }), /存档/);
});
