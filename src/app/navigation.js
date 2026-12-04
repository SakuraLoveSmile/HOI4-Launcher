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

// Contract 13.1: the jump-list task "检查创意工坊更新" navigates to 发现模组 with
// `refreshSteam: true`. The app must run the same refresh as the command palette and
// then clear the flag, so returning to the page later does not refresh again.
export function takeSteamRefresh(params) {
  if (!params || typeof params !== "object" || params.refreshSteam !== true)
    return null;
  const rest = { ...params };
  delete rest.refreshSteam;
  return { refresh: true, params: rest };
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
