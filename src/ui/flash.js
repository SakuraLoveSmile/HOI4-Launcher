// Shared "look here" flash for palette jumps (command-palette.md 3.2/3.4). The
// class is removed after the animation so a later jump can restart it.

let sequence = 0;

export function flashElement(node, duration = 1000) {
  if (!node?.classList) return null;
  const token = ++sequence;
  node.dataset.flashToken = String(token);
  node.classList.remove("is-flashing");
  // Force a style flush so removing and adding in the same frame restarts the fade.
  void node.offsetWidth;
  node.classList.add("is-flashing");
  const timer = setTimeout(() => {
    if (Number(node.dataset.flashToken) === token) {
      node.classList.remove("is-flashing");
      delete node.dataset.flashToken;
    }
  }, duration);
  return timer;
}

export function revealSetting(id) {
  if (!id || typeof document === "undefined") return null;
  return document.querySelector(`[data-setting="${CSS.escape(id)}"]`);
}
