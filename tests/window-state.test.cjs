"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const {
  createWindowStateStore,
  restoreRecord,
  serializeRecord,
} = require("../electron/window-state.cjs");

const area = { x: 0, y: 0, width: 1920, height: 1040 };

function tempFile(t) {
  const directory = path.join(
    os.tmpdir(),
    "ironclad-window-state-" + randomUUID(),
  );
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return path.join(directory, "window-state.json");
}

test("a saved rectangle round-trips through the store", (t) => {
  const file = tempFile(t);
  const store = createWindowStateStore({ filePath: file });
  assert.deepEqual(store.read([area]), { maximized: false, bounds: null });
  assert.equal(
    store.save({ x: 120, y: 80, width: 1440, height: 900 }, false),
    true,
  );
  assert.deepEqual(store.read([area]), {
    maximized: false,
    bounds: { x: 120, y: 80, width: 1440, height: 900 },
  });
  store.save({ x: 120, y: 80, width: 1440, height: 900 }, true);
  assert.deepEqual(store.read([area]), {
    maximized: true,
    bounds: { x: 120, y: 80, width: 1440, height: 900 },
  });
});

test("unreadable, foreign and oversized records fall back to the default window", (t) => {
  const file = tempFile(t);
  const store = createWindowStateStore({ filePath: file });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  for (const text of [
    "",
    "{",
    "[]",
    '{"version":2,"bounds":{"x":0,"y":0,"width":1200,"height":800}}',
    '{"version":1,"bounds":{"x":"0","y":0,"width":1200,"height":800}}',
    '{"version":1,"bounds":{"x":0,"y":0,"width":100,"height":800}}',
    JSON.stringify({
      version: 1,
      bounds: { x: 0, y: 0, width: 1200, height: 800 },
      pad: "x".repeat(5000),
    }),
  ]) {
    fs.writeFileSync(file, text);
    assert.deepEqual(
      store.read([area]),
      { maximized: false, bounds: null },
      text.slice(0, 40),
    );
  }
});

test("a rectangle that no longer touches any display is not restored", () => {
  const record = serializeRecord(
    { x: 4000, y: 300, width: 1200, height: 800 },
    false,
  );
  assert.deepEqual(restoreRecord(record, [area]), {
    maximized: false,
    bounds: null,
  });
  // A sliver of 80 px still counts as reachable.
  const edge = serializeRecord(
    { x: 1840, y: 300, width: 1200, height: 800 },
    false,
  );
  assert.deepEqual(restoreRecord(edge, [area]).bounds, {
    x: 1840,
    y: 300,
    width: 1200,
    height: 800,
  });
  // Without display information the rectangle is kept as-is.
  assert.equal(restoreRecord(record, []).bounds.width, 1200);
});

test("restore keeps maximized state even when bounds are unusable", () => {
  const record = JSON.stringify({
    version: 1,
    maximized: true,
    bounds: { x: -9000, y: 0, width: 1200, height: 800 },
  });
  assert.deepEqual(restoreRecord(record, [area]), {
    maximized: true,
    bounds: null,
  });
});

test("a failing write is reported through the logger and never throws", (t) => {
  const file = tempFile(t);
  const failures = [];
  const store = createWindowStateStore({
    filePath: file,
    fileOps: {
      statSync: () => {
        throw new Error("missing");
      },
      readFileSync: () => "",
      mkdirSync: () => {
        throw new Error("denied");
      },
      writeFileSync: () => {
        throw new Error("denied");
      },
    },
    log: (error) => failures.push(error.message),
  });
  assert.deepEqual(store.read([area]), { maximized: false, bounds: null });
  assert.equal(
    store.save({ x: 0, y: 0, width: 1200, height: 800 }, false),
    true,
  );
  assert.deepEqual(failures, ["denied"]);
});

test("an invalid rectangle is not serialized", () => {
  assert.equal(serializeRecord({ x: 0, y: 0, width: 0, height: 0 }), null);
  assert.equal(serializeRecord(null), null);
  assert.equal(
    serializeRecord({ x: 0, y: 0, width: 1000, height: 700 }, true),
    JSON.stringify({
      version: 1,
      maximized: true,
      bounds: { x: 0, y: 0, width: 1000, height: 700 },
    }),
  );
});
