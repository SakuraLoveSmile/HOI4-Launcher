// Command palette matching (roadmap-3 contract 11.1). Pure and dependency-free: the
// pinyin data is injected, so the rules can be tested without a dictionary and the
// panel can run before pinyin-pro has loaded.

const SEPARATORS = /[\s:：·›\-_.,，、'"“”()（）]/g;
const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const ALNUM = /^[a-z0-9]+$/;

export function normalize(text) {
  return String(text ?? "")
    .toLowerCase()
    .replace(SEPARATORS, "");
}

// Splits a label into words: Latin words, digits and runs of CJK characters. The
// separators above end a word; CJK runs are kept together so multi-character words can
// be looked up in one call.
export function tokenize(text) {
  const source = String(text ?? "");
  const tokens = [];
  let buffer = "";
  let kind = null;
  const flush = () => {
    if (buffer) tokens.push({ text: buffer, kind });
    buffer = "";
    kind = null;
  };
  for (const char of source) {
    const next = CJK.test(char)
      ? "cjk"
      : /[a-z0-9]/i.test(char)
        ? "latin"
        : "sep";
    if (next === "sep") {
      flush();
      continue;
    }
    if (kind && kind !== next) flush();
    kind = next;
    buffer += char;
  }
  flush();
  return tokens;
}

// Builds the three search strings for an entry (contract 11.1). `toPinyin` returns
// [{char, pinyin}] for CJK text; a missing implementation simply drops the pinyin
// strings and the entry falls back to name matching.
export function buildIndex(text, toPinyin) {
  let initials = "";
  let full = "";
  for (const token of tokenize(text)) {
    if (token.kind === "cjk") {
      const syllables = toPinyin?.(token.text) || [];
      for (const item of syllables) {
        const pinyin = String(item?.pinyin || "").toLowerCase();
        if (pinyin) initials += pinyin[0];
        full += pinyin;
      }
      continue;
    }
    const word = token.text.toLowerCase();
    // Abbreviations such as TNO stay whole in the initials string.
    if (/^[a-z]{2,5}$/.test(word) && token.text === token.text.toUpperCase())
      initials += word;
    else initials += word[0];
    full += word;
  }
  const words = tokenize(text).map((item) => normalize(item.text));
  return { name: normalize(text), text, words, ini: initials, py: full };
}

// Contract 11.1: name, then initials, then full pinyin, and only for letter/digit
// queries. A query with other characters is matched as a plain substring of the name.
export function matchQuery(query, entry) {
  const q = normalize(query);
  if (!q) return null;
  if (!ALNUM.test(q)) return entry.name.includes(q) ? "name" : null;
  // "name" means a word of the entry starts with the query, not the query itself.
  if ((entry.words || []).some((word) => word.startsWith(q))) return "name";
  if (entry.ini?.includes(q)) return "ini";
  if (q.length >= 3 && entry.py?.includes(q)) return "py";
  return null;
}

export const MODE_ORDER = { name: 0, ini: 1, py: 2 };

// Ranks one group: matches keep their original order inside each mode, and the group is
// capped (contract 11.1). Entries without a match are dropped.
export function rankGroup(entries, query, limit = 5) {
  const matched = [];
  entries.forEach((entry, order) => {
    const mode = matchQuery(query, entry);
    if (mode) matched.push({ entry, mode, order });
  });
  matched.sort(
    (a, b) => MODE_ORDER[a.mode] - MODE_ORDER[b.mode] || a.order - b.order,
  );
  return matched.slice(0, limit);
}

// The panel's whole result: groups stay in the order the caller gives them (actions,
// pages, playsets, mods) and empty groups disappear.
export function search(groups, query, limit = 5) {
  return groups
    .map((group) => ({
      id: group.id,
      items: rankGroup(group.entries, query, limit),
    }))
    .filter((group) => group.items.length);
}
