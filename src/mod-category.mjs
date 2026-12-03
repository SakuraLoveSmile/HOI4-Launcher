// Mod categories (roadmap-3 contract 6.3). The first matching rule wins. Kept free of
// Node APIs so the main process and the tests can share it.

export const CATEGORIES = [
  "total-conversion",
  "translation",
  "interface",
  "music",
  "graphics",
  "mechanics",
];

export const CATEGORY_ICONS = {
  "total-conversion": "Map",
  translation: "Type",
  interface: "SlidersHorizontal",
  music: "Music",
  graphics: "Image",
  mechanics: "SlidersHorizontal",
};

const has = (list, value) =>
  list.some((item) => String(item).toLowerCase() === value);

const rootsOnly = (entries, allowed, optional = []) =>
  entries.length > 0 &&
  entries.some((entry) => allowed.includes(entry) || optional.includes(entry)) &&
  entries.every((entry) => allowed.includes(entry) || optional.includes(entry));

/**
 * @param {object} input
 * @param {string[]} [input.tags]        descriptor tags
 * @param {string[]} [input.replacePaths] descriptor replace_path values
 * @param {string[]} [input.rootEntries]  lower-case top-level names inside the mod
 * @param {boolean}  [input.archived]     archive= mod: only tags are known
 */
export function classifyMod({
  tags = [],
  replacePaths = [],
  rootEntries = null,
  archived = false,
} = {}) {
  const list = tags.map((tag) => String(tag).toLowerCase());
  const replaces = replacePaths.map((value) =>
    String(value).toLowerCase().replace(/\\/g, "/"),
  );
  if (
    replaces.some(
      (path) => path === "history/states" || path === "history/countries",
    ) ||
    replaces.length >= 5 ||
    has(list, "total conversion")
  )
    return "total-conversion";

  if (has(list, "translation")) return "translation";
  if (!archived && Array.isArray(rootEntries)) {
    const entries = rootEntries.filter(
      (entry) => entry !== "descriptor.mod" && !entry.startsWith("thumbnail"),
    );
    if (entries.length === 1 && entries[0] === "localisation") return "translation";
    if (rootsOnly(entries, ["interface", "gfx"]) || rootsOnly(entries, ["interface"]))
      return "interface";
    const music = rootsOnly(entries, ["music", "sound"], ["localisation"]);
    if (music) return "music";
    const graphics = rootsOnly(entries, ["gfx", "portraits"], ["localisation"]);
    if (graphics && !entries.includes("interface") && !entries.some((entry) => entry.startsWith("gfx/interface")))
      return "graphics";
  }
  if (list.length === 1 && has(list, "sound")) return "music";
  if (list.length === 1 && has(list, "graphics")) return "graphics";
  return "mechanics";
}
