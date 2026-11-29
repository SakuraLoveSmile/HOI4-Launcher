"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

// The readiness check must distinguish "listening" from "failed to listen". The
// obvious implementation — looking for the address in the log — cannot: the
// failure message contains the address too.
test("a failed bind is not mistaken for a ready server", async () => {
  const { waitForPreview } = await import("../scripts/preview-server.mjs");
  let log =
    "error when starting preview server:\n" +
    "Error: listen EACCES: permission denied 127.0.0.1:4178";
  await assert.rejects(
    waitForPreview({
      server: { exitCode: null },
      getLog: () => log,
      origin: "http://127.0.0.1:4178",
      timeoutMs: 500,
    }),
    /failed to start/,
  );
  // The same log with the failure already happened must not hang either.
  await assert.rejects(
    waitForPreview({
      server: { exitCode: 1 },
      getLog: () => log,
      origin: "http://127.0.0.1:4178",
      timeoutMs: 500,
    }),
    /failed to start/,
  );
});

test("a ready server resolves once Vite prints the local address", async () => {
  const { waitForPreview } = await import("../scripts/preview-server.mjs");
  let log = "";
  const ready = waitForPreview({
    server: { exitCode: null },
    getLog: () => log,
    origin: "http://127.0.0.1:4191",
    timeoutMs: 2000,
  });
  log =
    "\n  VITE v6.0.0  ready in 240 ms\n\n  Local:   http://127.0.0.1:4191/\n";
  await ready;
});

// A server that starts but never reports the expected address must time out, not
// silently pass because some other address appeared.
test("an address for a different port is not accepted", async () => {
  const { waitForPreview } = await import("../scripts/preview-server.mjs");
  await assert.rejects(
    waitForPreview({
      server: { exitCode: null },
      getLog: () => "  Local:   http://127.0.0.1:9999/\n",
      origin: "http://127.0.0.1:4191",
      timeoutMs: 300,
    }),
    /did not report/,
  );
});

// Every UI script has to use this helper. Sixteen of them waited by grepping the
// log for the address, which also matches the failure line, so a busy port looked
// ready and the script failed later with a browser error page instead. Guard the
// migration in a test: a new script that pastes the old pattern fails here rather
// than confusing someone at 2 a.m.
test("no UI script reintroduces the log-grep readiness check", async () => {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const directory = path.resolve(__dirname, "../scripts");
  const offenders = [];
  for (const name of await fs.readdir(directory)) {
    if (!name.endsWith(".mjs") || name === "preview-server.mjs") continue;
    const text = await fs.readFile(path.join(directory, name), "utf8");
    // The old shape: a wait loop / predicate whose only condition is the address.
    if (
      /while\s*\(!\s*(?:log|serverLog)\.includes\(/.test(text) ||
      /\.includes\(\s*(?:"127\.0\.0\.1:|\s*origin\s*\))/.test(text)
    )
      offenders.push(name);
  }
  assert.deepEqual(
    offenders,
    [],
    `use waitForPreview: ${offenders.join(", ")}`,
  );
});
