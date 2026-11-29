// The built-in default playset and version instance are stored with Chinese names
// ("默认预设", "默认版本") and rendered verbatim. A non-Chinese first run therefore
// showed "Übersicht … 默认版本" side by side — measured in round 28 with --lang=de-DE.
//
// Only the *built-in* defaults are translated, and only while they still carry their
// original name: once the user renames either one, that name is theirs and must be
// shown exactly as typed.
const BUILT_IN = new Set(["默认预设", "默认版本"]);

export function builtInLabel(value, id, translate) {
  if (typeof value !== "string" || !value) return value;
  if (id !== undefined && id !== "default") return value;
  if (!BUILT_IN.has(value)) return value;
  return translate(value);
}
