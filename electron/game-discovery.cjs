"use strict";

// Other Hearts of Iron IV installations for the first-run wizard (contract 15.2).
// The launcher service supplies Steam library roots and the metadata reader; this
// module only enumerates and filters, so the rules stay testable without Electron.

const fs = require("node:fs/promises");
const path = require("node:path");

const canonical = (value) =>
  path
    .resolve(String(value || ""))
    .replace(/\\/g, "/")
    .toLowerCase();

async function readManifestInstallDir(root) {
  const text = await fs
    .readFile(path.join(root, "steamapps", "appmanifest_394360.acf"), "utf8")
    .catch(() => null);
  if (!text) return null;
  const match = text.match(/"installdir"\s*"((?:\\.|[^"\\])*)"/);
  return match ? match[1].replace(/\\\\/g, "\\") : null;
}

async function defaultFileExists(target) {
  try {
    return (await fs.stat(target)).isFile();
  } catch {
    return false;
  }
}

async function discoverOtherInstalls({
  roots = [],
  currentDirectory = "",
  instanceDirectories = [],
  readMetadata,
  fileExists = defaultFileExists,
} = {}) {
  // Contract 15.2: exclude the current game directory and every existing version
  // instance; only directories that really contain hoi4.exe qualify.
  const excluded = new Set(
    [currentDirectory, ...instanceDirectories].filter(Boolean).map(canonical),
  );
  const seen = new Set();
  const result = [];
  for (const raw of roots) {
    if (typeof raw !== "string" || !raw) continue;
    let root;
    try {
      root = path.resolve(raw);
    } catch {
      continue;
    }
    const installDir = await readManifestInstallDir(root);
    for (const directory of [
      installDir && path.join(root, "steamapps", "common", installDir),
      path.join(root, "steamapps", "common", "Hearts of Iron IV"),
    ]) {
      if (!directory) continue;
      const key = canonical(directory);
      if (seen.has(key) || excluded.has(key)) continue;
      seen.add(key);
      const exists = await fileExists(path.join(directory, "hoi4.exe")).catch(
        () => false,
      );
      if (!exists) continue;
      let version = null;
      if (readMetadata) {
        const metadata = await readMetadata(directory).catch(() => null);
        version = metadata?.version || null;
      }
      result.push({ directory, version });
    }
  }
  return result;
}

module.exports = { discoverOtherInstalls };
