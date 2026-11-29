"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { randomUUID } = require("node:crypto");
const { createWindowStateStore } = require("../electron/window-state.cjs");

function tempFile(t) {
  const directory = path.join(
    os.tmpdir(),
    "ironclad-window-reentrant-" + randomUUID(),
  );
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return path.join(directory, "window-state.json");
}

test("a save queued during a write is not dropped", (t) => {
  const file = tempFile(t);
  let reentered = false;
  const operations = {
    ...fs,
    mkdirSync: fs.mkdirSync.bind(fs),
    writeFileSync: (target, text, encoding) => {
      fs.writeFileSync(target, text, encoding);
      if (!reentered) {
        reentered = true;
        // Simulate a window event landing while the first write is in flight.
        store.save({ x: 10, y: 20, width: 1440, height: 900 }, false);
      }
    },
  };
  const store = createWindowStateStore({ filePath: file, fileOps: operations });
  store.save({ x: 30, y: 40, width: 1320, height: 820 }, false);
  assert.equal(reentered, true);
  assert.deepEqual(store.read([]).bounds, {
    x: 10,
    y: 20,
    width: 1440,
    height: 900,
  });
});
