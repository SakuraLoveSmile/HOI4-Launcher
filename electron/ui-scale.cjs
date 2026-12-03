"use strict";

// Interface scaling (roadmap-3 contract 14.3). The pure parts live here so the
// four steps, the minimum size and the work-area fallback stay testable without
// an Electron window.

const STEPS = Object.freeze([90, 100, 110, 125]);
const BASE_WIDTH = 1000;
const BASE_HEIGHT = 740;

const isStep = (value) => STEPS.includes(value);
const factorOf = (value) => (isStep(value) ? value / 100 : 1);

function minimumSize(value) {
  const factor = factorOf(value);
  return {
    width: Math.round(BASE_WIDTH * factor),
    height: Math.round(BASE_HEIGHT * factor),
  };
}

// A workspace that cannot hold the requested step falls back to the largest step
// it can, without rewriting the saved setting.
function fitStep(value, workArea) {
  if (!workArea?.width || !workArea?.height) return value;
  let chosen = STEPS[0];
  for (const step of STEPS) {
    const { width, height } = minimumSize(step);
    if (width <= workArea.width && height <= workArea.height) chosen = step;
  }
  if (isStep(value) && value <= chosen) return value;
  return chosen;
}

const zoomKeys = new Set(["0", "+", "-", "=", "numadd", "numsub", "num0"]);

// Ctrl/Cmd with a zoom key: the default application menu would zoom the page, so
// the key never reaches Chromium.
function blocksZoomShortcut(input) {
  if (!input || input.type !== "keyDown") return false;
  if (!(input.control || input.meta)) return false;
  const key = String(input.key || "").toLowerCase();
  return zoomKeys.has(key);
}

module.exports = {
  STEPS,
  BASE_WIDTH,
  BASE_HEIGHT,
  isStep,
  factorOf,
  minimumSize,
  fitStep,
  blocksZoomShortcut,
};
