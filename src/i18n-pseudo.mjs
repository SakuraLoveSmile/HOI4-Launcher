// Pseudo locale for development only (roadmap-3 contract 14.2). Every English
// string gets accented look-alike letters, placeholders stay intact, and the
// brackets plus trailing tildes push the length past 140% so truncation shows up.

const LOWER = "aå bƀ cç dð eé fƒ gğ hĥ iî jĵ kķ lļ mɱ nñ oô pþ qǫ rŕ sš tţ uû vṽ wŵ xẋ yý zž".split(" ");
const UPPER = "AÅ BƁ CÇ DÐ EÉ FƑ GĞ HĤ IÎ JĴ KĶ LĻ MⱮ NÑ OÔ PÞ QǪ RŔ SŠ TŢ UÛ VṼ WŴ XẊ YÝ ZŽ".split(" ");

const table = Object.create(null);
for (const pair of [...LOWER, ...UPPER]) {
  const [from, to] = [...pair];
  table[from] = to;
}

const placeholder = /\{[^{}]+\}/g;

export function pseudoText(source) {
  const text = String(source);
  const tokens = [];
  const masked = text.replace(placeholder, (match) => {
    tokens.push(match);
    return "\u0000" + (tokens.length - 1) + "\u0000";
  });
  const replaced = masked
    .replace(/[a-z]/gi, (letter) => table[letter] || letter)
    .replace(/\u0000(\d+)\u0000/g, (_, index) => tokens[Number(index)]);
  const length = [...text].length;
  const tildes = "~".repeat(Math.max(1, Math.ceil(length * 0.4) - 3));
  return "[" + replaced + " " + tildes + "]";
}

export function pseudoCatalog(catalog) {
  const result = Object.create(null);
  for (const [key, value] of Object.entries(catalog))
    result[key] = pseudoText(value);
  return result;
}
