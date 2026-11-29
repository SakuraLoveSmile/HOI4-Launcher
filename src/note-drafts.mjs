// Round 46 measured a real loss: typing notes for one play session and then switching
// to another discarded the text with no warning — switching back showed an empty box.
// The notes are the only user-authored data on the statistics page, so losing them
// silently is worse than losing a filter.
//
// Round 64 extends this beyond the page: the statistics page unmounts whenever the user
// visits another tab, which threw away the in-memory Map even though the user never hit
// 保存. The drafts are now mirrored into localStorage, so switching pages (or reloading
// the renderer) keeps the text until it is saved or explicitly cleared.
const STORAGE_KEY = "ironclad.note-drafts.v1";
const MAX_DRAFTS = 200;
const MAX_TEXT = 4000;

function store() {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}
function load() {
  const target = store();
  if (!target) return [];
  try {
    const raw = target.getItem(STORAGE_KEY);
    if (!raw) return [];
    const entries = JSON.parse(raw);
    if (!Array.isArray(entries)) return [];
    return entries
      .filter(
        (entry) =>
          Array.isArray(entry) &&
          typeof entry[0] === "string" &&
          entry[0].length <= 4096 &&
          typeof entry[1] === "string" &&
          entry[1].length <= MAX_TEXT,
      )
      .slice(0, MAX_DRAFTS);
  } catch {
    return [];
  }
}
function persist(drafts) {
  const target = store();
  if (!target) return;
  try {
    const entries = [...drafts.entries()].slice(0, MAX_DRAFTS);
    if (entries.length) target.setItem(STORAGE_KEY, JSON.stringify(entries));
    else target.removeItem(STORAGE_KEY);
  } catch {
    // A full or disabled store must never break typing notes.
  }
}

export function createDrafts() {
  return new Map(load());
}

export function draftFor(drafts, id, saved) {
  if (!drafts || typeof drafts.get !== "function") return saved ?? "";
  const draft = drafts.get(id);
  return typeof draft === "string" ? draft : (saved ?? "");
}

// Records the text being typed. A draft equal to the saved value is not "unsaved", so
// it is dropped instead of lingering forever.
export function rememberDraft(drafts, id, text, saved) {
  if (!drafts || typeof drafts.set !== "function") return;
  if (typeof text !== "string" || text === (saved ?? "")) drafts.delete(id);
  else drafts.set(id, text);
  persist(drafts);
}

export function hasUnsaved(drafts, id, saved) {
  if (!drafts || typeof drafts.has !== "function") return false;
  return drafts.has(id) && drafts.get(id) !== (saved ?? "");
}

export function unsavedCount(drafts) {
  if (!drafts || typeof drafts.size !== "number") return 0;
  return drafts.size;
}
