// Escape closes the topmost layer (docs/ui-refactor/shell.md 6). Every overlay
// registers itself here when it opens; the single document listener then closes
// exactly one layer, in reverse opening order, instead of each component racing the
// others with its own keydown handler.

const layers = [];

export function pushLayer(close) {
  if (typeof close !== "function") return () => {};
  layers.push(close);
  return () => {
    const index = layers.lastIndexOf(close);
    if (index >= 0) layers.splice(index, 1);
  };
}

export function layerDepth() {
  return layers.length;
}

export function closeTopLayer() {
  const close = layers[layers.length - 1];
  if (!close) return false;
  close();
  const index = layers.lastIndexOf(close);
  if (index >= 0) layers.splice(index, 1);
  return true;
}

// Installs the one document-level listener. Returns its cleanup.
export function installEscapeShortcut(target) {
  const node = target || document;
  function onKeyDown(event) {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    if (!layers.length) return;
    event.preventDefault();
    closeTopLayer();
  }
  node.addEventListener("keydown", onKeyDown);
  return () => node.removeEventListener("keydown", onKeyDown);
}

// Ctrl+Z / Cmd+Z undoes the newest record (contract 5.2). It is not a layer shortcut:
// dialogs keep their own modifier handling and Escape stays the only layer key.
export function installUndoShortcut(handler) {
  function onKeyDown(event) {
    if (event.defaultPrevented) return;
    if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey)
      return;
    if (String(event.key).toLowerCase() !== "z") return;
    const target = event.target;
    const tag = target?.tagName;
    // Typing in a field keeps the browser's own undo.
    if (tag === "INPUT" || tag === "TEXTAREA" || target?.isContentEditable)
      return;
    event.preventDefault();
    handler();
  }
  document.addEventListener("keydown", onKeyDown);
  return () => document.removeEventListener("keydown", onKeyDown);
}

// Palette-era global shortcuts (command-palette.md 5). Ctrl+K belongs to the palette
// itself; these three are global and stay quiet while a dialog owns the keyboard.
export function installGlobalShortcuts(handlers = {}) {
  function onKeyDown(event) {
    if (event.defaultPrevented) return;
    const tag = event.target?.tagName;
    const typing =
      tag === "INPUT" || tag === "TEXTAREA" || event.target?.isContentEditable;
    if (event.altKey && !event.ctrlKey && !event.metaKey && /^[1-8]$/.test(event.key || "")) {
      event.preventDefault();
      handlers.onPage?.(Number(event.key) - 1);
      return;
    }
    if (!(event.ctrlKey || event.metaKey) || event.altKey || typing) return;
    const key = String(event.key || "").toLowerCase();
    if (key === "enter") {
      event.preventDefault();
      handlers.onLaunch?.();
      return;
    }
    if (key === "p") {
      event.preventDefault();
      handlers.onPlayset?.();
    }
  }
  document.addEventListener("keydown", onKeyDown);
  return () => document.removeEventListener("keydown", onKeyDown);
}
