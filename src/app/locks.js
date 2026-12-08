import { useEffect, useState } from "react";

// Per-resource locks (roadmap-3 contract 4). The old global busy flag let one save
// lock the whole window; here a lock only covers the resource it touches, so two
// unrelated edits can proceed. The main process serialises writes regardless; these
// locks exist to keep the interface honest about what is in flight.

const holders = new Map();
const listeners = new Set();

// Which resource an action writes. Anything not listed falls back to "settings",
// which keeps the conservative behaviour for one-off actions.
const ACTION_KEYS = [
  [/^launch$/, "launch"],
  [/^refresh$/, "settings"],
  [/^choose$/, "settings"],
  [/^game-instance$/, "instance"],
  [/^dlc/, "dlc"],
  [/^coverage/, "coverage"],
  [/^snapshot/, "snapshots"],
  [/^steam/, "steam"],
  // Launcher download (docs/mod-repository.md): its own queue, apart from Steam's.
  [/^direct/, "direct"],
  [/^campaign/, "campaign"],
  [/^project/, "project"],
  [/^mod/, "playset"],
];

export function keysForAction(action) {
  for (const [pattern, key] of ACTION_KEYS)
    if (pattern.test(String(action))) return [key];
  if (String(action).startsWith("playset")) return ["playset"];
  return ["settings"];
}

function conflicts(left, right) {
  if (left === right) return true;
  if (left === "instance" || right === "instance") return true;
  if (
    left === "launch" &&
    (right.startsWith("playset:") || right === "playset" || right === "dlc")
  )
    return true;
  if (
    right === "launch" &&
    (left.startsWith("playset:") || left === "playset" || left === "dlc")
  )
    return true;
  return false;
}

export function isLocked(keys) {
  const wanted = [].concat(keys);
  for (const held of holders.keys())
    for (const key of wanted) if (conflicts(key, held)) return held;
  return null;
}

function notify() {
  for (const listener of listeners) listener();
}

// Runs `task` while holding every key, or returns null when a conflicting resource is
// already busy. Returns whatever the task returns.
export async function runExclusive(keys, task) {
  const wanted = [].concat(keys);
  if (isLocked(wanted)) return null;
  for (const key of wanted) holders.set(key, (holders.get(key) || 0) + 1);
  notify();
  try {
    return await task();
  } finally {
    for (const key of wanted) {
      const count = (holders.get(key) || 1) - 1;
      if (count > 0) holders.set(key, count);
      else holders.delete(key);
    }
    notify();
  }
}

export function useLock(key) {
  const [, bump] = useState(0);
  useEffect(() => {
    const listener = () => bump((value) => value + 1);
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, []);
  return {
    locked: Boolean(isLocked(key)),
    holder: isLocked(key),
    run: (task) => runExclusive(key, task),
  };
}
