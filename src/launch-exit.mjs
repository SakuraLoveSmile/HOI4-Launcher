// A game that dies right after launch is the one case the launcher used to say
// nothing about. `launchStatus.lastExitCode` was recorded in the main process and
// read by nobody: measured in round 25 by faking a spawn that emits `exit 3221225477`
// (0xC0000005, the access violation HOI4 most often dies with) — the state carried
// the code, and the window showed the same "游戏已就绪 / 启动游戏" hero as before.
//
// This module turns that number into the sentence the user needs. Windows reports a
// crashed process as its unsigned NTSTATUS value, so the raw decimal is meaningless
// to a person; the common ones get named and everything else is shown as hex.
const KNOWN = new Map([
  [0xc0000005, "access-violation"],
  [0xc000001d, "illegal-instruction"],
  [0xc0000094, "divide-by-zero"],
  [0xc00000fd, "stack-overflow"],
  [0xc0000135, "missing-dll"],
  [0xc0000142, "dll-init-failed"],
  [0xc0000409, "stack-buffer-overrun"],
  [0x80000003, "breakpoint"],
]);

// Returns null when nothing is wrong (still running, clean exit, or no report yet).
export function launchFailure(code) {
  if (code === null || code === undefined) return null;
  if (typeof code !== "number" || !Number.isFinite(code)) return null;
  if (code === 0) return null;
  // Node reports Windows NTSTATUS values as signed int32 in some paths and unsigned
  // in others; normalise both to the unsigned form before looking anything up.
  const unsigned = code < 0 ? code + 0x100000000 : code;
  const key =
    KNOWN.get(unsigned) ?? (unsigned >= 0x80000000 ? "crashed" : "exited");
  return {
    code,
    hex: "0x" + unsigned.toString(16).toUpperCase().padStart(8, "0"),
    key,
    // A plain exit (1..127) is usually a deliberate quit or a launcher-side problem;
    // anything with the high bit set is a crash. The distinction changes the advice.
    crashed: unsigned >= 0x80000000,
  };
}
