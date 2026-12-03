"use strict";

const english = Object.freeze(
  Object.assign(
    Object.create(null),
    require("../src/locales/en-backend-a.json"),
    require("../src/locales/en-backend-b.json"),
    require("../src/locales/en-backend-c.json"),
    require("../src/locales/en-part-a.json"),
    require("../src/locales/en-part-b.json"),
    require("../src/locales/en-shell.json"),
  ),
);
const languageInfo = require("../src/language-info.json");
const catalogs = Object.freeze({
  en: english,
  de: Object.freeze(
    Object.assign(Object.create(null), require("../src/locales/de.json")),
  ),
  es: Object.freeze(
    Object.assign(Object.create(null), require("../src/locales/es.json")),
  ),
  fr: Object.freeze(
    Object.assign(Object.create(null), require("../src/locales/fr.json")),
  ),
  ja: Object.freeze(
    Object.assign(Object.create(null), require("../src/locales/ja.json")),
  ),
  ko: Object.freeze(
    Object.assign(Object.create(null), require("../src/locales/ko.json")),
  ),
  pl: Object.freeze(
    Object.assign(Object.create(null), require("../src/locales/pl.json")),
  ),
  pt: Object.freeze(
    Object.assign(Object.create(null), require("../src/locales/pt.json")),
  ),
  ru: Object.freeze(
    Object.assign(Object.create(null), require("../src/locales/ru.json")),
  ),
  tr: Object.freeze(
    Object.assign(Object.create(null), require("../src/locales/tr.json")),
  ),
  "zh-hant": Object.freeze(
    Object.assign(Object.create(null), require("../src/locales/zh-hant.json")),
  ),
});

function createNativeI18n() {
  let language = "zh-hans";
  return {
    setLanguage(value) {
      // Missing preferences belong to older Chinese-only settings. Unavailable
      // launcher languages use English until their catalogs exist.
      language = !value
        ? "zh-hans"
        : languageInfo.some((item) => item.id === value)
          ? value
          : "en";
    },
    t(key, values) {
      // Call only for explicit application labels, never paths, user content
      // or exported data. No template matching or recursive translation.
      const text =
        language === "zh-hans" || !Object.hasOwn(english, key)
          ? key
          : Object.hasOwn(catalogs[language], key)
            ? catalogs[language][key]
            : english[key];
      // Native labels such as the tray status line carry `{0}` placeholders; the
      // renderer has always interpolated them, and the main process must too.
      if (!values || typeof values !== "object" || !text.includes("{")) return text;
      return text.replace(/\{(\d+)\}/g, (match, index) =>
        Object.hasOwn(values, index) ? String(values[index]) : match,
      );
    },
  };
}

module.exports = { createNativeI18n };
