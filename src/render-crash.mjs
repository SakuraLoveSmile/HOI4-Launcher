// The error boundary offers one escape: reload the window. If the exception is not
// transient — a data shape that is always wrong, a half-applied update, a damaged
// install — reloading lands on the same crash, and the user is in a loop with no
// other information. Measured in round 27 with three malformed states
// (`settings: null`, `playsets: "nope"`, `game: null`): all three crashed on the
// first render AND on every reload, showing byte-identical text.
//
// So the message escalates after a repeat: the first crash explains what happened,
// the second says reloading is not going to fix it and what to do instead.
//
// The count lives in sessionStorage, which survives a reload of the same window but
// not a restart of the launcher — a one-off glitch still recovers quietly. It is
// cleared only after the window has stayed up for a while, never on mount: after a
// reload the boundary mounts before the child throws, so clearing on mount would
// reset every retry and the escalation would never happen.
const KEY = "ironclad-render-crashes";
const LIMIT = 99;

export function readCrashCount(storage) {
  try {
    const value = Number(storage?.getItem(KEY));
    return Number.isInteger(value) && value > 0 && value <= LIMIT ? value : 0;
  } catch {
    return 0;
  }
}

export function bumpCrashCount(storage) {
  const next = Math.min(readCrashCount(storage) + 1, LIMIT);
  try {
    storage?.setItem(KEY, String(next));
  } catch {
    /* Blocked storage must not break the fallback itself. */
  }
  return next;
}

export function clearCrashCount(storage) {
  try {
    storage?.removeItem(KEY);
  } catch {
    /* Ignore: the count is a hint, not state the app depends on. */
  }
}

// 0 = first crash, 1 = reloaded once and crashed again, 2 = still crashing.
export function crashStage(count) {
  if (!Number.isFinite(count) || count <= 1) return 0;
  return count === 2 ? 1 : 2;
}

// The fallback's own text. It deliberately does not go through the i18n catalogs:
// the boundary has to render when I18nProvider itself is what failed, and calling
// t() there could crash a second time. Keeping the strings in this module (rather
// than inline in the .jsx) makes that exception explicit instead of looking like an
// oversight to tests/i18n.test.cjs, which rejects unlocalized Chinese in JSX.
export const CRASH_TEXT = {
  0: {
    title: "界面出现错误",
    description:
      "这一页没能渲染出来。可以重新载入界面继续；已保存的播放集与设置不受影响。",
    action: "重新载入界面",
  },
  1: {
    title: "重新载入后仍然出错",
    description:
      "同一个错误又出现了一次，说明它不是偶发问题。可以再试一次；若仍然停在这一页，请把下面的错误信息反馈给开发者，或重启启动器。",
    action: "再试一次",
  },
  2: {
    title: "界面反复出错",
    description:
      "重新载入无法修复这个错误。已保存的播放集、模组选择与设置都在磁盘上，不会因此丢失；请重启启动器，若问题依旧，请把下面的错误信息反馈给开发者。",
    action: "再试一次",
  },
};

export const CRASH_COPY_LABEL = "复制错误信息";
