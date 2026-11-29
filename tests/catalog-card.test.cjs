"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

// Round 38 measured the problem: with a realistic 18-card catalogue the download panel
// (progress + cancel) sits at y≈2261 in a 1000 px window, so pressing 下载并安装 on
// an upper card produced no visible feedback except every button going grey. These
// tests pin the per-card state that fixes it.
const JOB = (overrides = {}) => ({
  modId: "1001",
  status: "downloading",
  progress: { receivedBytes: 512, totalBytes: 2048 },
  ...overrides,
});

test("the card that is downloading says so, with a percentage", async () => {
  const { catalogCardState } = await import("../src/catalog-card.mjs");
  const mine = catalogCardState(JOB(), "1001", false);
  assert.equal(mine.active, true);
  assert.equal(mine.labelKey, "正在下载");
  assert.equal(mine.statusKey, "downloading");
  assert.equal(mine.percent, 25);
});

test("other cards keep their own label and stay quiet", async () => {
  const { catalogCardState } = await import("../src/catalog-card.mjs");
  const other = catalogCardState(JOB(), "1002", false);
  assert.equal(other.active, false);
  assert.equal(other.labelKey, "下载并安装");
  assert.equal(other.statusKey, null);
  assert.equal(other.percent, null);
  // An already-installed card keeps "检查并更新" while a different mod downloads.
  const installed = catalogCardState(JOB(), "1002", true);
  assert.equal(installed.labelKey, "检查并更新");
});

test("a finished job releases the card", async () => {
  const { catalogCardState } = await import("../src/catalog-card.mjs");
  for (const status of ["succeeded", "failed", "cancelled", "interrupted"]) {
    const done = catalogCardState(JOB({ status }), "1001", false);
    assert.equal(done.active, false, status);
    assert.equal(done.labelKey, "下载并安装", status);
  }
  // Once installed the same card offers the update check again.
  const installed = catalogCardState(
    JOB({ status: "succeeded" }),
    "1001",
    true,
  );
  assert.equal(installed.labelKey, "检查并更新");
});

test("ids are compared as strings and a missing job is safe", async () => {
  const { catalogCardState } = await import("../src/catalog-card.mjs");
  assert.equal(
    catalogCardState(JOB({ modId: 1001 }), "1001", false).active,
    true,
  );
  assert.equal(catalogCardState(null, "1001", false).labelKey, "下载并安装");
  assert.equal(
    catalogCardState(undefined, "1001", true).labelKey,
    "检查并更新",
  );
  // A job without progress must not produce NaN%.
  const noProgress = catalogCardState(
    JOB({ progress: undefined, status: "queued" }),
    "1001",
    false,
  );
  assert.equal(noProgress.percent, null);
  assert.equal(noProgress.active, true);
});

test("every label the card can show exists in the catalog", async () => {
  const fs = require("node:fs/promises");
  const path = require("node:path");
  // The catalog labels are split across the English catalogs; load them all rather
  // than guessing which part file holds a given key.
  const directory = path.resolve(__dirname, "../src/locales");
  const english = {};
  for (const name of await fs.readdir(directory)) {
    if (!name.startsWith("en-") || !name.endsWith(".json")) continue;
    Object.assign(
      english,
      JSON.parse(await fs.readFile(path.join(directory, name), "utf8")),
    );
  }
  for (const key of ["检查并更新", "下载并安装", "正在下载"])
    assert.ok(Object.hasOwn(english, key), `missing English for ${key}`);
});
