import { useCallback, useState } from "react";

// Page filters belong to the person, not to the page instance. Leaving a page
// unmounts it, so every source tab, status filter, sort order and search box was
// reset on the way back — a user who set up "未加入播放集 + 名称 Z→A + kaiser"
// had to redo it after every glance at the overview.
//
// The memory is deliberately per process, not per disk: a remembered filter
// survives a page switch, but a restart starts clean, so a forgotten filter can
// never make a list look empty after an update.
const remembered = new Map();

export function useRememberedView(key, defaults) {
  const [view, setView] = useState(() => ({
    ...defaults,
    ...(remembered.get(key) || {}),
  }));
  // update() takes a patch object or a function from the previous view to a
  // patch, so callers keep the functional-update form they already use.
  const update = useCallback(
    (patch) =>
      setView((previous) => {
        const next = {
          ...previous,
          ...(typeof patch === "function" ? patch(previous) : patch),
        };
        remembered.set(key, next);
        return next;
      }),
    [key],
  );
  return [view, update];
}

// Tests need a clean slate between cases; nothing in the app calls this.
export function forgetRememberedViews() {
  remembered.clear();
}
