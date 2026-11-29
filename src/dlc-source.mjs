// Which set of DLC switches the DLC page is currently showing.
//
// A playset starts out following the game's own `dlc_load.json`
// (`disabledDlcIds: null`). The first toggle pins an explicit list for that
// playset, and pinning is one-way: toggling back writes `[]`, an explicit *empty*
// list, so whatever the game file had disabled is dropped. The backend precedence
// is playset → global → file; this helper mirrors it so the sentence shown next to
// the switches always describes the switches themselves.
export function dlcSource({
  playsetDisabledDlcIds,
  globalDisabledDlcIds,
  fileDisabledIds,
}) {
  const effective =
    playsetDisabledDlcIds ?? globalDisabledDlcIds ?? fileDisabledIds ?? [];
  return {
    inherited: playsetDisabledDlcIds == null,
    disabledCount: Array.isArray(effective) ? effective.length : 0,
  };
}
