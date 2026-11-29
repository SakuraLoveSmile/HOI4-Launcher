// Controls that trigger a save are rendered with `disabled={busy}`, and a disabled
// element cannot hold focus: the browser moves it to <body>. When the save finishes
// the control is re-enabled, but focus is not restored, so a keyboard user is
// stranded after every single change.
//
// Measured in round 29 on the real app: switching the UI language with ArrowDown
// (SELECT → disabled → BODY), changing the launch mode the same way, and toggling a
// DLC switch with Space all ended with `document.activeElement === BODY`. Toggling
// five DLCs in a row meant re-tabbing into the grid five times.
//
// These helpers remember which control had focus so it can be put back after the
// save settles — but only when the user has not focused something else meanwhile,
// which would mean they moved on deliberately.
//
// Every entry carries BOTH a stable attribute and a structural path, because a
// language switch or a DLC toggle changes the `aria-label` the attribute lookup
// would use: the attribute misses and the path is what actually restores focus.
//
// The path is an index list over *element* children (not "siblings with the same
// tag"): recording same-tag indexes while walking and then indexing all children
// while searching silently mismatched on any mixed-tag parent — that bug is why a
// DLC switch inside `<article>` never regained focus while the language selector did.
const ATTRS = ["data-testid", "aria-label", "name", "id"];
const ATTEMPTS = 120;
const FRAME_MS = 16;

function tagOf(node) {
  return typeof node?.tagName === "string" ? node.tagName.toLowerCase() : "";
}

function pathOf(node, doc) {
  const path = [];
  let current = node;
  while (current && current !== doc.body && path.length < 32) {
    const parent = current.parentElement;
    if (!parent) break;
    const index = [...parent.children].indexOf(current);
    if (index < 0) return [];
    path.unshift(index);
    current = parent;
  }
  return path;
}

// Describe the active element without keeping it (and its subtree) alive.
function describe(node, doc) {
  if (!node || !doc || node === doc.body || node === doc.documentElement)
    return null;
  const tag = tagOf(node);
  if (!tag) return null;
  const entry = { tag };
  for (const attribute of ATTRS) {
    const value = node.getAttribute?.(attribute);
    if (value) {
      entry.attribute = attribute;
      entry.value = value;
      break;
    }
  }
  const path = pathOf(node, doc);
  if (path.length) entry.path = path;
  return entry.attribute || entry.path ? entry : null;
}

function byAttribute(entry, doc) {
  const nodes = doc.querySelectorAll?.(entry.tag) ?? [];
  for (const node of nodes)
    if (node.getAttribute?.(entry.attribute) === entry.value) return node;
  return null;
}

function byPath(entry, doc) {
  let current = doc.body;
  for (const index of entry.path || []) {
    current = current?.children?.[index] ?? null;
    if (!current) return null;
  }
  return current && tagOf(current) === entry.tag ? current : null;
}

export function captureFocus(doc = globalThis.document) {
  return describe(doc?.activeElement, doc);
}

// One attempt: true only when focus actually landed on the remembered control.
export function restoreFocus(entry, doc = globalThis.document) {
  if (!entry || !doc) return false;
  const active = doc.activeElement;
  // If the user has moved on, that choice wins over the one we remembered.
  if (active && active !== doc.body && active !== doc.documentElement)
    return false;
  const target =
    (entry.attribute ? byAttribute(entry, doc) : null) ?? byPath(entry, doc);
  if (!target || target.disabled) return false;
  if (typeof target.focus !== "function") return false;
  target.focus({ preventScroll: true });
  return doc.activeElement === target;
}

// Retry until the control is reachable again. React commits the re-enabled control
// asynchronously and the save itself lasts as long as the disk takes (over a second
// on a busy machine), so a fixed one-frame delay silently gives up in exactly the
// case that matters. Returns a cancel function for the caller.
export function restoreFocusWhenReady(
  entry,
  doc = globalThis.document,
  schedule = (fn) => setTimeout(fn, FRAME_MS),
) {
  if (!entry) return () => {};
  let cancelled = false;
  let attempts = 0;
  const step = () => {
    if (cancelled || attempts++ >= ATTEMPTS) return;
    if (restoreFocus(entry, doc)) return;
    // Stop early if the user has focused something else — retrying would fight them.
    const active = doc?.activeElement;
    if (active && active !== doc.body && active !== doc.documentElement) return;
    schedule(step);
  };
  schedule(step);
  return () => {
    cancelled = true;
  };
}
