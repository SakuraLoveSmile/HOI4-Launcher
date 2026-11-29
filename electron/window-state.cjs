"use strict";

// Remembering the window size/position is a small quality-of-life feature, but
// it reads a file that another process could edit, so keep the parse strict and
// the fallback silent: an unreadable or nonsensical record simply yields the
// default window.

const MAX_BYTES = 4096;
const MIN_WIDTH = 320;
const MAX_DIMENSION = 32768;
// A saved rectangle must still cover a visible sliver of a current work area;
// otherwise a monitor change would restore the window off screen.
const MIN_VISIBLE_EDGE = 80;

const isObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const integer = (value, min, max) =>
  Number.isInteger(value) && value >= min && value <= max ? value : null;

function normalizeRect(value) {
  if (!isObject(value)) return null;
  const width = integer(value.width, MIN_WIDTH, MAX_DIMENSION);
  const height = integer(value.height, MIN_WIDTH, MAX_DIMENSION);
  const x = integer(value.x, -MAX_DIMENSION, MAX_DIMENSION);
  const y = integer(value.y, -MAX_DIMENSION, MAX_DIMENSION);
  if (width === null || height === null || x === null || y === null)
    return null;
  return { x, y, width, height };
}

function overlaps(rect, area) {
  const left = Math.max(rect.x, area.x);
  const right = Math.min(rect.x + rect.width, area.x + area.width);
  const top = Math.max(rect.y, area.y);
  const bottom = Math.min(rect.y + rect.height, area.y + area.height);
  return right - left >= MIN_VISIBLE_EDGE && bottom - top >= MIN_VISIBLE_EDGE;
}

/**
 * Reads a saved window record.
 * Returns {maximized, bounds|null} where bounds is null when no usable
 * rectangle exists (first run, corrupt file, monitor layout changed).
 */
function restoreRecord(raw, workAreas = []) {
  let data = raw;
  if (Buffer.isBuffer(data)) data = data.toString("utf8");
  if (typeof data === "string") {
    if (data.length > MAX_BYTES) return { maximized: false, bounds: null };
    try {
      data = JSON.parse(data.replace(/^\uFEFF/, ""));
    } catch {
      return { maximized: false, bounds: null };
    }
  }
  if (!isObject(data) || data.version !== 1)
    return { maximized: false, bounds: null };
  const maximized = data.maximized === true;
  const bounds = normalizeRect(data.bounds);
  if (!bounds) return { maximized, bounds: null };
  if (Array.isArray(workAreas) && workAreas.length) {
    const areas = workAreas.map((area) => normalizeRect(area)).filter(Boolean);
    if (areas.length && !areas.some((area) => overlaps(bounds, area)))
      return { maximized, bounds: null };
  }
  return { maximized, bounds };
}

function serializeRecord(bounds, maximized) {
  const rect = normalizeRect(bounds);
  if (!rect) return null;
  return JSON.stringify({
    version: 1,
    maximized: maximized === true,
    bounds: rect,
  });
}

function createWindowStateStore({ filePath, fileOps, log = () => {} }) {
  if (typeof filePath !== "string" || !filePath)
    throw new Error("窗口状态路径无效。");
  const fs = fileOps || require("node:fs");
  let writing = false;
  let pending = null;
  function read(workAreas = []) {
    try {
      const stat = fs.statSync(filePath);
      if (!stat.isFile() || stat.size > MAX_BYTES)
        return { maximized: false, bounds: null };
      return restoreRecord(fs.readFileSync(filePath, "utf8"), workAreas);
    } catch {
      return { maximized: false, bounds: null };
    }
  }
  function flush() {
    if (!pending || writing) return;
    const text = pending;
    pending = null;
    writing = true;
    try {
      fs.mkdirSync(require("node:path").dirname(filePath), {
        recursive: true,
      });
      fs.writeFileSync(filePath, text, "utf8");
    } catch (error) {
      log(error);
    } finally {
      writing = false;
      // A re-entrant save during the write left a newer rectangle pending; drain it
      // instead of dropping it on the floor.
      if (pending) flush();
    }
  }
  // Saving is best effort and synchronous at most once per settled window
  // event: a failed write must never surface as a launcher error.
  function save(bounds, maximized) {
    const text = serializeRecord(bounds, maximized);
    if (!text) return false;
    pending = text;
    flush();
    return true;
  }
  return { read, save };
}

module.exports = {
  createWindowStateStore,
  restoreRecord,
  serializeRecord,
  MIN_VISIBLE_EDGE,
};
