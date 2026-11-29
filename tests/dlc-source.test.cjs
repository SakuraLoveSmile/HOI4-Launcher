"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

// A playset starts out following the game's own dlc_load.json (`disabledDlcIds:
// null`). The first DLC toggle pins an explicit list, and pinning is one-way:
// toggling back writes `[]`, an explicit empty list. Everything the game file had
// disabled is then dropped — measured in round 23: the playset began following a
// file with "Death or Dishonor" disabled, one toggle and one undo later both DLCs
// were enabled, and the next launch wrote `disabled_dlcs: []` over the file.
//
// The UI cannot un-pin without a new settings field, so the least it can do is say
// which mode it is in. These tests pin the mode calculation itself.
const mode = async (options) => {
  const { dlcSource } = await import("../src/dlc-source.mjs");
  return dlcSource(options);
};

test("a playset without its own list is shown as following the game file", async () => {
  const result = await mode({
    playsetDisabledDlcIds: null,
    globalDisabledDlcIds: null,
    fileDisabledIds: ["dlc/a.dlc", "dlc/b.dlc"],
  });
  assert.equal(result.inherited, true);
  assert.equal(result.disabledCount, 2);
});

test("an explicit list — including an empty one — means the playset owns it", async () => {
  // This is the case that surprised a user: [] is not "unset", it is "nothing
  // disabled, decided by this playset".
  const empty = await mode({
    playsetDisabledDlcIds: [],
    globalDisabledDlcIds: null,
    fileDisabledIds: ["dlc/a.dlc"],
  });
  assert.equal(empty.inherited, false);
  assert.equal(empty.disabledCount, 0);

  const own = await mode({
    playsetDisabledDlcIds: ["dlc/c.dlc"],
    globalDisabledDlcIds: null,
    fileDisabledIds: ["dlc/a.dlc"],
  });
  assert.equal(own.inherited, false);
  assert.equal(own.disabledCount, 1);
});

test("the global list is used when the playset has none", async () => {
  const result = await mode({
    playsetDisabledDlcIds: null,
    globalDisabledDlcIds: ["dlc/global.dlc"],
    fileDisabledIds: ["dlc/a.dlc"],
  });
  // The backend precedence is playset → global → file; the panel must agree or its
  // sentence would contradict the switches next to it.
  assert.equal(result.inherited, true);
  assert.equal(result.disabledCount, 1);
});
