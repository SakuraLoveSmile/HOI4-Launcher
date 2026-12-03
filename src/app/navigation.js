// State-based router (roadmap-3 contract 3.2). No URL, no history: a page id plus
// optional parameters that the target page reads on arrival.
//
// The app owns the state; this module only carries messages to it, so any component
// (the sidebar, a dock link, a page shortcut) can navigate without prop drilling.

let handler = () => {};

export function bindNavigation(next) {
  handler = typeof next === "function" ? next : () => {};
  return () => {
    if (handler === next) handler = () => {};
  };
}

export function openPage(id, params) {
  handler(id, params || {});
}

// The scrolling container is the main column now, not the window (shell.md 4).
// Components that reset the reading position call this instead of window.scrollTo.
export function scrollToTop() {
  if (typeof document === "undefined") return;
  const main = document.querySelector(".shell-main");
  if (main) main.scrollTo({ top: 0 });
  else window.scrollTo(0, 0);
}

export const PAGE_IDS = [
  "home",
  "mods",
  "dlc",
  "discover",
  "campaigns",
  "performance",
  "projects",
  "settings",
  "triage",
  "onboarding",
];
