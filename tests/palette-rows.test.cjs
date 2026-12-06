"use strict";

// Palette command data (command-palette.md 3.2/3.5). Pure helpers so the recent
// bookkeeping and the settings row registry do not live only in the component.

const test = require("node:test");
const assert = require("node:assert/strict");

test("recent entries are newest-first, unique and capped at five", async () => {
  const { nextRecent, RECENT_LIMIT } = await import(
    "../src/features/palette/recent.mjs"
  );
  let recent = [];
  for (const id of ["a", "b", "c", "a", "d", "e", "f"]) {
    recent = nextRecent(recent, { id });
  }
  assert.deepEqual(
    recent.map((entry) => entry.id),
    ["f", "e", "d", "a", "c"],
  );
  assert.equal(recent.length, RECENT_LIMIT);
});

test("an empty query pads to four with the documented quick actions", async () => {
  const { recentIds } = await import("../src/features/palette/recent.mjs");
  const available = new Set([
    "page.settings",
    "action.launch",
    "page.mods",
    "playset.current",
    "action.steam-updates",
  ]);
  assert.deepEqual(
    recentIds(
      [{ id: "page.settings" }],
      ["action.launch", "page.mods", "playset.current", "action.steam-updates"],
      available,
    ),
    ["page.settings", "action.launch", "page.mods", "playset.current"],
  );
  assert.deepEqual(
    recentIds(
      [],
      ["action.launch", "page.mods", "playset.current", "action.steam-updates"],
      available,
    ),
    ["action.launch", "page.mods", "playset.current", "action.steam-updates"],
  );
  // Unavailable entries are skipped rather than shown disabled.
  assert.deepEqual(
    recentIds([], ["action.launch", "page.mods", "playset.current"], new Set(["action.launch", "page.mods"])),
    ["action.launch", "page.mods"],
  );
});

test("settings rows cover the five groups and the game-provided option fields", async () => {
  const { settingsRows, SETTINGS_GROUPS } = await import(
    "../src/features/palette/settings-rows.mjs"
  );
  const rows = settingsRows({
    settings: { launcherPreferences: { uiScale: 110 } },
    gameOptions: {
      layout: [
        {
          category: "Graphics",
          settings: [
            { name: "display_mode", label: "display mode" },
            { name: "vsync", label: "vsync" },
          ],
        },
      ],
    },
  });
  assert.deepEqual(Object.keys(SETTINGS_GROUPS).sort(), [
    "game",
    "general",
    "maintenance",
    "steam",
    "storage",
  ]);
  assert.ok(rows.some((row) => row.id === "language"));
  assert.ok(rows.some((row) => row.id === "game-directory"));
  assert.ok(rows.some((row) => row.id === "steam-client"));
  assert.ok(rows.some((row) => row.id === "userData"));
  assert.ok(rows.some((row) => row.id === "diagnostics-export"));
  const scale = rows.find((row) => row.id === "ui-scale");
  assert.equal(scale.hint, "当前 {0}%");
  assert.deepEqual(scale.hintValues, [110]);
  const mode = rows.find((row) => row.id === "game-option.display_mode");
  assert.equal(mode.group, "game");
  assert.equal(mode.label, "显示模式");
  assert.ok(rows.some((row) => row.id === "game-option.vsync"));
});

test("every dynamic settings label and hint exists in the English catalog", async () => {
  const { english } = await import("../src/i18n-core.mjs");
  const { settingsRows, SETTINGS_GROUPS } = await import(
    "../src/features/palette/settings-rows.mjs"
  );
  const { GAME_OPTION_LABELS } = await import("../src/game-option-labels.mjs");
  const rows = settingsRows({
    settings: { launcherPreferences: { uiScale: 110 } },
    gameOptions: {
      layout: [
        {
          settings: Object.keys(GAME_OPTION_LABELS).map((name) => ({
            name,
            label: name,
          })),
        },
      ],
    },
  });
  const keys = [
    ...Object.values(SETTINGS_GROUPS),
    ...Object.values(GAME_OPTION_LABELS),
    ...rows.flatMap((row) => [
      row.label,
      ...(typeof row.hint === "string" ? [row.hint] : []),
    ]),
  ];
  for (const key of new Set(keys)) {
    if (!/[㐀-鿿]/.test(key)) continue;
    assert.ok(Object.hasOwn(english, key), "missing English translation: " + key);
  }
});
