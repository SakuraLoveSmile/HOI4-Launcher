"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");

// Round 31 unified the two mod bulk buttons on one rule. Round 32 found the DLC panel
// had the same asymmetry: 停用筛选结果 confirmed with a count, while 启用筛选结果 acted
// immediately and stated nothing. Both directions now go through bulkAddState.
test("both DLC bulk directions use the shared rule", async () => {
  const source = await fs.readFile(
    path.resolve(__dirname, "../src/ParityPanels.jsx"),
    "utf8",
  );
  // The enable direction must consult the shared helper, not hand-roll a threshold.
  assert.match(source, /enableBulk\s*=\s*bulkAddState\(enableCount\)/);
  assert.match(source, /enableBulk\.confirm/);
  assert.match(source, /enableBulk\.showCount/);
  // And it must ask through a confirmation block, like the disable direction.
  assert.match(source, /confirmEnable/);
  // Literal ids, so the i18n coverage check can see every string used in JSX.
  assert.match(source, /id=\{"启用 \{0\} 个 DLC"\}/);
  assert.match(
    source,
    /id="将启用筛选出的 \{0\} 个 DLC；DLC 选择随播放集保存，可随时重新停用。"/,
  );
});

test("a batch of DLC behaves like a batch of mods", async () => {
  const { bulkAddState } = await import("../src/bulk-add.mjs");
  // One DLC left to enable: plain label, no dialog.
  assert.deepEqual(bulkAddState(1), {
    confirm: false,
    showCount: false,
    count: 1,
  });
  // The whole 42-DLC library: stated count and a confirmation.
  assert.deepEqual(bulkAddState(42), {
    confirm: true,
    showCount: true,
    count: 42,
  });
});

test("every user-visible string in the DLC dialog is in the catalogs", async () => {
  const english = {
    ...JSON.parse(
      await fs.readFile(
        path.resolve(__dirname, "../src/locales/en-part-a.json"),
        "utf8",
      ),
    ),
    ...JSON.parse(
      await fs.readFile(
        path.resolve(__dirname, "../src/locales/en-shell.json"),
        "utf8",
      ),
    ),
  };
  for (const key of [
    "启用 {0} 个 DLC",
    "将启用筛选出的 {0} 个 DLC；DLC 选择随播放集保存，可随时重新停用。",
    "启用这些 DLC",
    "启用筛选结果",
    "停用筛选结果",
  ])
    assert.ok(
      Object.hasOwn(english, key),
      `missing English translation for ${key}`,
    );
});
