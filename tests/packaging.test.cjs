"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// Round 71: the 0.30.0 portable build shipped without `src/playset-name.mjs`, so the main
// process died on startup with "Cannot find module '../src/playset-name.mjs'". The source
// tree has the file and every test ran from the source tree, so nothing caught it — only
// the packaged executable was broken. These checks compare the main process's real
// requires against the electron-builder file list so a missing entry fails the suite.

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(
  fs.readFileSync(path.join(root, "package.json"), "utf8"),
);
const files = packageJson.build.files;

// Only the glob forms this config actually uses: `**/*`, `*`, and literals.
function matches(relativePath, pattern) {
  const normal = relativePath.split(path.sep).join("/");
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  const regex = escaped
    .replace(/\*\*\/\*/g, ".*")
    .replace(/\*\*/g, ".*")
    .replace(/\*/g, "[^/]*");
  return new RegExp(`^${regex}$`).test(normal);
}

test("every parent-directory require in the main process is packaged", () => {
  const sources = fs
    .readdirSync(path.join(root, "electron"))
    .filter((name) => name.endsWith(".cjs"));
  const needed = new Set();
  for (const name of sources) {
    const text = fs.readFileSync(path.join(root, "electron", name), "utf8");
    for (const match of text.matchAll(
      /require\(\s*["']\.\.\/([\w./-]+)["']\s*\)/g,
    ))
      needed.add(match[1]);
  }
  assert.ok(needed.size > 0, "the scan found no parent-directory requires");
  const missing = [...needed]
    .filter((relative) => !files.some((pattern) => matches(relative, pattern)))
    .sort();
  assert.deepEqual(
    missing,
    [],
    `these files are required by the main process but excluded from the build: ${missing.join(", ")}`,
  );
});

test("the shared runtime modules the main process imports are all present in src", () => {
  const library = fs.readFileSync(
    path.join(root, "electron", "launcher-service.cjs"),
    "utf8",
  );
  for (const match of library.matchAll(
    /require\(\s*["']\.\.\/([\w./-]+\.mjs)["']\s*\)/g,
  )) {
    const file = path.join(root, match[1]);
    assert.ok(
      fs.existsSync(file),
      `${match[1]} is required but does not exist`,
    );
  }
});

test("the src glob covers every .mjs shared with the renderer", () => {
  // A new shared module must not silently fall outside `src/*.mjs`.
  const modules = fs
    .readdirSync(path.join(root, "src"))
    .filter((name) => name.endsWith(".mjs"));
  assert.ok(modules.length > 0);
  for (const name of modules)
    assert.ok(
      files.some((pattern) => matches(`src/${name}`, pattern)),
      `src/${name} is not covered by build.files`,
    );
});
