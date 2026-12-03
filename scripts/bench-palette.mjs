// Palette hot path at 2000 mods (command-palette.md 6): build the index once, then
// measure every keystroke's search. Runs the same pure functions the panel uses.

const { buildIndex, search } = await import("../src/features/palette/match.mjs");

const toPinyin = (text) =>
  [...text].map((char) => ({ char, pinyin: char === "汉" ? "han" : char === "化" ? "hua" : "" }));

const words = ["汉化补丁", "The New Order", "Kaiserreich", "Militarum", "国策扩展", "地图重制"];
const entries = Array.from({ length: 2000 }, (_, index) =>
  buildIndex(words[index % words.length] + " " + index, toPinyin),
);

const query = "hanhuabuding".slice(0, 1);
const timings = [];
for (const char of "hanhuabuding") {
  const start = performance.now();
  search([{ id: "mods", entries }], query + char);
  timings.push(performance.now() - start);
}
const buildStart = performance.now();
for (const word of words) for (let index = 0; index < 400; index += 1) buildIndex(word, toPinyin);
const buildMs = performance.now() - buildStart;
const max = Math.max(...timings);
console.log(
  JSON.stringify({
    mods: entries.length,
    buildPerEntryMs: Number((buildMs / 2400).toFixed(4)),
    maxKeystrokeMs: Number(max.toFixed(2)),
    medianKeystrokeMs: Number(
      timings.slice().sort((a, b) => a - b)[Math.floor(timings.length / 2)].toFixed(2),
    ),
    under50ms: max < 50,
  }),
);
