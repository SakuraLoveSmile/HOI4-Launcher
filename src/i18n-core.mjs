import * as runtime from "./i18n-runtime.mjs";
import german from "./locales/de.json" with { type: "json" };
import spanish from "./locales/es.json" with { type: "json" };
import french from "./locales/fr.json" with { type: "json" };
import japanese from "./locales/ja.json" with { type: "json" };
import korean from "./locales/ko.json" with { type: "json" };
import polish from "./locales/pl.json" with { type: "json" };
import portuguese from "./locales/pt.json" with { type: "json" };
import russian from "./locales/ru.json" with { type: "json" };
import turkish from "./locales/tr.json" with { type: "json" };
import traditional from "./locales/zh-hant.json" with { type: "json" };

// Node-side view of the i18n core: every catalog is registered up front so
// tests and non-renderer scripts can translate synchronously. The renderer uses
// i18n-runtime.mjs directly and loads the same JSON files on demand.
const sources = {
  de: german,
  es: spanish,
  fr: french,
  ja: japanese,
  ko: korean,
  pl: polish,
  pt: portuguese,
  ru: russian,
  tr: turkish,
  "zh-hant": traditional,
};
for (const [language, value] of Object.entries(sources))
  runtime.registerCatalog(language, value);
const freezeCatalog = (value) =>
  Object.freeze(Object.assign(Object.create(null), value));
export const catalogs = Object.freeze({
  en: runtime.english,
  de: freezeCatalog(german),
  es: freezeCatalog(spanish),
  fr: freezeCatalog(french),
  ja: freezeCatalog(japanese),
  ko: freezeCatalog(korean),
  pl: freezeCatalog(polish),
  pt: freezeCatalog(portuguese),
  ru: freezeCatalog(russian),
  tr: freezeCatalog(turkish),
  "zh-hant": freezeCatalog(traditional),
});
export const {
  languages,
  english,
  availableLanguage,
  translatedTemplate,
  translate,
  formatDiagnostic,
  translateMessage,
} = runtime;
