"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");

// The diagnostics log records one event per IPC call, minus a hand-maintained list of
// polled "state" channels. Round 34 measured the real profile: 103 of 162 recorded
// events (64%) were `steam-missing:state` and `steam:state`, and not a single record
// was an error — the noise had pushed everything useful out of the retention window.
//
// The list had drifted from `passiveChannels` by fourteen entries, so it is now
// derived from it. These tests pin both properties: the derivation cannot drift, and
// real polling channels stay out of the log.
async function source() {
  return fs.readFile(path.resolve(__dirname, "../electron/main.cjs"), "utf8");
}

test("quiet channels are derived from the passive channel list", async () => {
  const text = await source();
  assert.match(
    text,
    /const quietChannels = new Set\(\s*\[\.\.\.passiveChannels\]\.filter/,
    "the log-exclusion list must be derived, not hand-maintained",
  );
  // The old duplicated literal must be gone.
  assert.doesNotMatch(
    text,
    /else if \(\s*!\[[\s\S]{0,800}?\]\.includes\(name\)\s*\)\s*recordEvent\(name, "ok"\)/,
    "the inline channel array is still there",
  );
});

test("window actions stay in the log while polling does not", async () => {
  const text = await source();
  // Window events are user actions and must remain visible in a diagnostics export.
  assert.match(text, /!name\.startsWith\("window:"\)/);
  const passive = /const passiveChannels = new Set\(\[([\s\S]*?)\]\);/.exec(
    text,
  );
  assert.ok(passive, "passiveChannels not found");
  const names = [...passive[1].matchAll(/"([a-z0-9:-]+)"/g)].map(
    (match) => match[1],
  );
  // Every polled channel the launcher actually uses must be in the quiet set.
  for (const name of [
    "steam:state",
    "steam-missing:state",
    "news:state",
    "pdx:state",
    "update:state",
    "launcher:state",
    "launcher:status",
  ])
    assert.ok(
      names.includes(name),
      `${name} is polled but missing from passiveChannels`,
    );
});
