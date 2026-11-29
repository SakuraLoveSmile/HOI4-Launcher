"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");

// Round 26 gave the renderer an error boundary; round 27 made it escalate instead of
// looping; round 34 found the remaining hole — the error was shown to the user and
// could be copied, but it never reached the diagnostics log, so a bug report carried
// a sentence and no record at all.
//
// The fix is a one-way, bounded channel. These tests pin the parts that would silently
// regress: the bridge method exists, the renderer calls it from the boundary, and the
// main process refuses anything but a short plain string.
async function read(file) {
  return fs.readFile(path.resolve(__dirname, "..", file), "utf8");
}

test("the preload exposes a renderer error channel", async () => {
  const text = await read("electron/preload.cjs");
  assert.match(
    text,
    /reportRendererError: \(detail\) =>\s*invoke\("diagnostics:renderer-error"/,
  );
});

test("the boundary reports the exception it caught", async () => {
  const main = await read("src/main.jsx");
  assert.match(main, /onError=\{\(error\) => \{/);
  assert.match(main, /reportRendererError/);
  // Reporting must be guarded: the bridge may be exactly what failed.
  assert.match(main, /catch \{[^}]*Reporting must never break/);
});

test("the main process bounds and sanitizes what the renderer sends", async () => {
  const text = await read("electron/main.cjs");
  const handler =
    /handle\("diagnostics:renderer-error", \(input\) => \{([\s\S]*?)\n    \}\);/.exec(
      text,
    );
  assert.ok(handler, "diagnostics:renderer-error handler not found");
  const body = handler[1];
  // Rejects non-strings, empty strings and anything over 800 characters.
  assert.match(body, /typeof input !== "string"/);
  assert.match(body, /!input\.trim\(\)/);
  assert.match(body, /input\.length > 800/);
  // Strips absolute paths before the detail is stored.
  assert.match(body, /\[path\]/);
  // Records as an error event.
  assert.match(body, /recordEvent\("renderer:error", "error", detail\)/);
});

test("the renderer channel is not a general-purpose event writer", async () => {
  const text = await read("electron/main.cjs");
  const handler =
    /handle\("diagnostics:renderer-error", \(input\) => \{([\s\S]*?)\n    \}\);/.exec(
      text,
    );
  // The action name is fixed; the input never becomes an action.
  assert.doesNotMatch(handler[1], /recordEvent\(input/);
  assert.doesNotMatch(handler[1], /recordEvent\([^)]*action/);
});
