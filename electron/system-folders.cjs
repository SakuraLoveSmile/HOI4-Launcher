"use strict";

// System folder access for the renderer (roadmap-3 contract 3.3). The renderer never
// sends a path: it sends one of these fixed keys and the main process resolves it
// from the current state. Node keeps the rules here so they can be tested without
// Electron.
const fs = require("node:fs/promises");
const path = require("node:path");

const FOLDER_KEYS = [
  "userData",
  "localMods",
  "gameLogs",
  "workshopContent",
  "settings",
];

function missing(key) {
  return new Error("目录不存在：" + (key || "未配置"));
}

async function resolveSystemFolder(key, paths) {
  if (!FOLDER_KEYS.includes(key)) throw new Error("不支持的目录：" + String(key));
  const target = paths ? paths[key] : null;
  if (typeof target !== "string" || !target.trim()) throw missing(key);
  let stat;
  try {
    stat = await fs.stat(target);
  } catch (error) {
    if (error.code === "ENOENT") throw missing(target);
    throw error;
  }
  if (!stat.isDirectory()) throw missing(target);
  return path.resolve(target);
}

// Only names and modification times leave this function: the launcher never reads
// the game's log contents.
async function readGameLogSummary(gameLogs) {
  if (typeof gameLogs !== "string" || !gameLogs.trim()) return { latest: null };
  let entries;
  try {
    entries = await fs.readdir(gameLogs, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return { latest: null };
    throw error;
  }
  let latest = null;
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (!entry.name.toLowerCase().endsWith(".log")) continue;
    const stat = await fs.stat(path.join(gameLogs, entry.name)).catch(() => null);
    if (!stat) continue;
    if (!latest || stat.mtimeMs > latest.modifiedAt)
      latest = { name: entry.name, modifiedAt: stat.mtimeMs };
  }
  return { latest };
}

function runtimeInfo({ packaged, platform, version, workArea } = {}) {
  const width = Number(workArea ? workArea.width : 0);
  const height = Number(workArea ? workArea.height : 0);
  return {
    packaged: Boolean(packaged),
    platform: String(platform || process.platform),
    version: String(version || ""),
    workArea: {
      width: Number.isFinite(width) ? Math.round(width) : 0,
      height: Number.isFinite(height) ? Math.round(height) : 0,
    },
  };
}

module.exports = { FOLDER_KEYS, resolveSystemFolder, readGameLogSummary, runtimeInfo };
