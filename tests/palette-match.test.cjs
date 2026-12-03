"use strict";

// Command palette matching (roadmap-3 contract 11.1). The five queries from the
// prototype are the acceptance examples; the rest cover the edge cases the spec lists.

const test = require("node:test");
const assert = require("node:assert/strict");

const load = () => import("../src/features/palette/match.mjs");

// A tiny dictionary is enough for the rules; the real panel injects pinyin-pro.
const DICT = {
  汉: "han",
  化: "hua",
  补: "bu",
  丁: "ding",
  切: "qie",
  换: "huan",
  调: "tiao",
  试: "shi",
  重: "chong",
  庆: "qing",
  银: "yin",
  行: "hang",
};
const toPinyin = (text) =>
  [...text].map((char) => ({ char, pinyin: DICT[char] || "" }));

const entry = async (text, extra) => {
  const { buildIndex } = await load();
  const base = buildIndex(text, toPinyin);
  if (!extra) return base;
  const more = buildIndex(extra, toPinyin);
  return { ...base, ini: base.ini + more.ini, py: base.py + more.py };
};

test("pinyin initials and full pinyin are built for Chinese labels", async () => {
  const item = await entry("汉化补丁");
  assert.equal(item.ini, "hhbd");
  assert.equal(item.py, "hanhuabuding");
});

test("an all-caps abbreviation stays whole in the initials string", async () => {
  const item = await entry("TNO 汉化补丁");
  assert.equal(item.ini, "tnohhbd");
  assert.equal(item.py, "tnohanhuabuding");
});

test("English words contribute their first letter and their full spelling", async () => {
  const item = await entry("The New Order: Last Days of Europe");
  assert.equal(item.ini, "tnoldoe");
  assert.equal(item.py, "theneworderlastdaysofeurope");
});

test("the prototype queries match through name, initials and full pinyin", async () => {
  const { matchQuery } = await load();
  const hanhua = await entry("汉化");
  assert.equal(matchQuery("hh", hanhua), "ini");
  assert.equal(matchQuery("hanhua", hanhua), "py");
  const tno = await entry("The New Order");
  assert.equal(matchQuery("tno", tno), "ini");
  const qiehuan = await entry("切换");
  assert.equal(matchQuery("qh", qiehuan), "ini");
  const tiaoshi = await entry("调试");
  assert.equal(matchQuery("ts", tiaoshi), "ini");
});

test("full pinyin needs at least three characters", async () => {
  const { matchQuery } = await load();
  const item = await entry("汉化补丁");
  assert.equal(matchQuery("han", item), "py");
  // Two letters cannot reach the full-pinyin string: "ha" only matches a name prefix.
  assert.equal(matchQuery("ha", item), null);
});

test("a Chinese query falls back to plain name containment", async () => {
  const { matchQuery } = await load();
  const item = await entry("汉化补丁");
  assert.equal(matchQuery("汉化", item), "name");
  assert.equal(matchQuery("汉化补丁", item), "name");
  assert.equal(matchQuery("汉化工具", item), null);
});

test("a playset can be found through its switch sentence", async () => {
  const { matchQuery } = await load();
  const item = await entry("中国战役", "切换到中国战役");
  assert.equal(matchQuery("qh", item), "ini");
});

test("separators and case are ignored", async () => {
  const { normalize, matchQuery } = await load();
  assert.equal(normalize("The New Order: Last Days"), "theneworderlastdays");
  assert.equal(normalize("汉化 · 补丁"), "汉化补丁");
  const item = await entry("The New Order");
  assert.equal(matchQuery("new", item), "name");
});

test("an empty query matches nothing", async () => {
  const { matchQuery } = await load();
  const item = await entry("汉化");
  assert.equal(matchQuery("", item), null);
  assert.equal(matchQuery("   ", item), null);
});

test("a very long query matches nothing instead of throwing", async () => {
  const { matchQuery } = await load();
  const item = await entry("汉化");
  assert.equal(matchQuery("x".repeat(500), item), null);
});

test("groups rank name before initials before full pinyin and cap at five", async () => {
  const { rankGroup } = await load();
  const { buildIndex } = await load();
  const entries = [
    buildIndex("汉化", toPinyin),
    buildIndex("切换", toPinyin),
    buildIndex("重q", toPinyin),
    buildIndex("测试", toPinyin),
    buildIndex("调试", toPinyin),
    buildIndex("别的", toPinyin),
    buildIndex("还有一些", toPinyin),
  ];
  const ranked = rankGroup(entries, "q");
  assert.ok(ranked.length <= 5);
  // A name hit outranks an initials hit, whatever the original order.
  assert.equal(ranked[0].entry.text, "重q");
  assert.equal(ranked[1].entry.text, "切换");
  assert.equal(ranked[0].mode, "name");
  assert.equal(ranked[1].mode, "ini");
});

test("empty groups disappear from the result", async () => {
  const { search, buildIndex } = await load();
  const groups = [
    { id: "actions", entries: [buildIndex("汉化", toPinyin)] },
    { id: "mods", entries: [] },
  ];
  const result = search(groups, "zz");
  assert.deepEqual(result, []);
});

test("a missing pinyin provider leaves name matching working", async () => {
  const { buildIndex, matchQuery } = await load();
  const item = buildIndex("汉化补丁", null);
  assert.equal(item.ini, "");
  assert.equal(matchQuery("汉化", item), "name");
  assert.equal(matchQuery("hh", item), null);
});
