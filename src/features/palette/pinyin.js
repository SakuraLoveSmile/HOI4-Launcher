// Pinyin data for the command palette (roadmap-3 contract 11.3). pinyin-pro is loaded
// on demand and only when a label actually contains Chinese, so the dictionary stays
// out of the first paint. A failed load degrades to name matching instead of throwing.

const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const cache = new Map();
let pending = null;
let broken = false;

export function hasChinese(text) {
  return CJK.test(String(text ?? ""));
}

async function load() {
  if (broken) return null;
  if (!pending) {
    pending = import("pinyin-pro")
      .then((module) => module.pinyin || module.default?.pinyin || null)
      .catch(() => {
        // A missing dictionary only costs pinyin search; the panel still works.
        broken = true;
        return null;
      });
  }
  return pending;
}

/**
 * Contract 11.3 interface: toPinyin(text) -> [{char, pinyin}]. Unknown characters map
 * to an empty pinyin rather than being dropped, so positions stay aligned.
 */
export async function toPinyin(text) {
  const source = String(text ?? "");
  if (!source) return [];
  const pinyin = await load();
  if (!pinyin) return [];
  return [...source].map((char) => {
    if (cache.has(char)) return { char, pinyin: cache.get(char) };
    let value = "";
    if (CJK.test(char)) {
      const result = pinyin(char, { toneType: "none", type: "array" });
      value = Array.isArray(result) ? String(result[0] || "") : String(result || "");
    }
    cache.set(char, value);
    return { char, pinyin: value };
  });
}

// Synchronous view of the cache, for index building after `warmIndex` has run.
export function toPinyinSync(text) {
  const source = String(text ?? "");
  return [...source].map((char) => ({ char, pinyin: cache.get(char) || "" }));
}

// Fills the cache for every character that appears in the given labels.
export async function warmIndex(labels) {
  const characters = new Set();
  for (const label of labels || [])
    for (const char of String(label ?? "")) if (CJK.test(char)) characters.add(char);
  if (!characters.size) return;
  await toPinyin([...characters].join(""));
}
