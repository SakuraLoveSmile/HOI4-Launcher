// Undo records (roadmap-3 contract 5). The model lives in the renderer only: every
// operation that can be undone keeps a snapshot and a reader that writes that snapshot
// back. Records disappear as soon as the scope they describe has been written to by
// anything else, so a toast can never restore a state the user has moved on from.

const MAX_RECORDS = 3;
const TTL_MS = 10_000;

let records = [];
let sequence = 0;
const revisions = new Map();
let writes = 0;
const listeners = new Set();
let schedule = (callback, delay) => setTimeout(callback, delay);
let clearSchedule = (handle) => clearTimeout(handle);

export function configureUndo({
  schedule: next,
  clearSchedule: nextClear,
} = {}) {
  if (next) schedule = next;
  if (nextClear) clearSchedule = nextClear;
}

export function subscribeUndo(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emit() {
  for (const listener of listeners) listener(listUndo());
}

export function listUndo() {
  return records.map(({ id, label, scope, link }) => ({
    id,
    label,
    scope,
    link,
  }));
}

export function revisionOf(scope) {
  return revisions.get(scope) || 0;
}

export function writeCount() {
  return writes;
}

// Any write to a scope invalidates the records that belong to it. Called for every
// save, including the ones that push no record (single switches, reordering).
export function recordWrite(scope) {
  writes += 1;
  const scopes = Array.isArray(scope) ? scope : [scope].filter(Boolean);
  for (const item of scopes) revisions.set(item, revisionOf(item) + 1);
  const before = records.length;
  records = records.filter((record) => {
    const alive = !record.scope || !scopes.includes(record.scope);
    if (!alive) clearSchedule(record.timer);
    return alive;
  });
  if (records.length !== before) emit();
}

export function pushUndo({ label, scope, apply, link }) {
  const record = {
    id: "undo-" + (sequence += 1),
    label,
    scope,
    apply,
    link,
    revision: revisionOf(scope),
    // Ctrl+Z also refuses when anything was written after this record was pushed.
    writes,
    timer: null,
  };
  record.timer = schedule(() => dismissUndo(record.id), TTL_MS);
  records = [...records, record];
  while (records.length > MAX_RECORDS) {
    const dropped = records.shift();
    clearSchedule(dropped.timer);
  }
  emit();
  return record.id;
}

export function dismissUndo(id) {
  const record = records.find((item) => item.id === id);
  if (!record) return;
  clearSchedule(record.timer);
  records = records.filter((item) => item.id !== id);
  emit();
}

// Only used when the active playset changes: those records describe a playset that is
// no longer in front of the user.
export function clearPlaysetRecords() {
  const before = records.length;
  records = records.filter((record) => {
    const alive = !String(record.scope || "").startsWith("playset:");
    if (!alive) clearSchedule(record.timer);
    return alive;
  });
  if (records.length !== before) emit();
}

// Any activePlaysetId change (dock, command palette, campaign continue, drop import,
// undo restore) makes playset-scoped records describe a page the user has left.
let activePlayset = null;
export function syncActivePlayset(id) {
  if (!id) return;
  if (activePlayset !== null && activePlayset !== id) clearPlaysetRecords();
  activePlayset = id;
}

export function resetUndo() {
  for (const record of records) clearSchedule(record.timer);
  records = [];
  revisions.clear();
  writes = 0;
  sequence = 0;
  activePlayset = null;
  emit();
}

async function applyRecord(record) {
  if (revisionOf(record.scope) !== record.revision)
    return { ok: false, reason: "stale" };
  // Capture "newer" before apply(): the operation itself usually writes to its own
  // scope, which removes this record from the list. Looking it up afterwards made
  // the index -1 and dropped every older record as well.
  const index = records.findIndex((item) => item.id === record.id);
  const newer = new Set(
    (index >= 0 ? records.slice(index + 1) : []).map((item) => item.id),
  );
  try {
    await record.apply();
  } catch (error) {
    dismissUndo(record.id);
    return { ok: false, reason: error?.message || String(error) };
  }
  for (const item of records) {
    if (item.id === record.id || newer.has(item.id))
      clearSchedule(item.timer);
  }
  records = records.filter(
    (item) => item.id !== record.id && !newer.has(item.id),
  );
  writes += 1;
  revisions.set(record.scope, revisionOf(record.scope) + 1);
  emit();
  return { ok: true };
}

export async function undoRecord(id) {
  const record = records.find((item) => item.id === id);
  if (!record) return { ok: false, reason: "missing" };
  return applyRecord(record);
}

// Ctrl+Z and the command palette only undo the newest record, and only while nothing
// has been written since it was pushed.
export async function undoLatest() {
  const record = records[records.length - 1];
  if (!record) return { ok: false, reason: "empty" };
  if (record.revision !== revisionOf(record.scope) || writes !== record.writes)
    return { ok: false, reason: "stale" };
  return applyRecord(record);
}
