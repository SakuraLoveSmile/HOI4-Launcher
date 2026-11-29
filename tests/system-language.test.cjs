"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  mapSystemLanguage,
  SUPPORTED,
} = require("../electron/system-language.cjs");

// The launcher ships 11 translated catalogs plus English, but a brand-new profile
// always opened in Chinese: `DEFAULT_SETTINGS.launcherPreferences.language` was a
// hard-coded "zh-hans". Measured in round 28 by launching with --lang=de-DE,
// --lang=en-US and --lang=ja-JP against an empty profile — navigator.language
// reported the requested locale and every one of them still rendered 总览 / 启动游戏.
//
// A first run must follow the operating system. These tests pin the mapping only;
// the persisted-settings path is covered by the service tests and never changes.
test("every supported language maps from its own locale", () => {
  const cases = {
    en: ["en", "en-US", "en-GB"],
    de: ["de", "de-DE", "de-AT"],
    es: ["es", "es-ES", "es-419"],
    fr: ["fr", "fr-FR", "fr-CA"],
    ja: ["ja", "ja-JP"],
    ko: ["ko", "ko-KR"],
    pl: ["pl", "pl-PL"],
    pt: ["pt", "pt-BR", "pt-PT"],
    ru: ["ru", "ru-RU"],
    tr: ["tr", "tr-TR"],
    "zh-hans": ["zh", "zh-CN", "zh-Hans-CN", "zh-SG"],
    "zh-hant": ["zh-TW", "zh-HK", "zh-MO", "zh-Hant-TW"],
  };
  for (const [expected, locales] of Object.entries(cases))
    for (const locale of locales)
      assert.equal(mapSystemLanguage(locale), expected, locale);
  // Every mapped value must be a language the service accepts, or the first save
  // would fail validation with "启动器语言无效".
  for (const locale of ["de-DE", "en-US", "zh-TW", "ja-JP"])
    assert.ok(SUPPORTED.has(mapSystemLanguage(locale)), locale);
});

test("an unknown or missing locale keeps the Chinese default", () => {
  for (const value of [undefined, null, "", "   ", "xx-YY", "tlh", 42, {}])
    assert.equal(mapSystemLanguage(value), "zh-hans", String(value));
});

test("locale tags are normalized before matching", () => {
  // Chromium and Node hand these back with different casing and separators.
  assert.equal(mapSystemLanguage("DE-de"), "de");
  assert.equal(mapSystemLanguage("de_DE"), "de");
  assert.equal(mapSystemLanguage("ZH-tw"), "zh-hant");
  assert.equal(mapSystemLanguage("zh_HK"), "zh-hant");
  assert.equal(mapSystemLanguage("  ja-JP  "), "ja");
});
