"use strict";

// The launcher ships 11 translated catalogs plus English, but a brand-new profile
// always opened in Chinese: `DEFAULT_SETTINGS.launcherPreferences.language` is a
// hard-coded "zh-hans". Measured in round 28 by launching with `--lang=de-DE`,
// `--lang=en-US` and `--lang=ja-JP` against an empty profile — `navigator.language`
// reported the requested locale, and every one of them still rendered 总览 / 启动游戏.
//
// So the first run has to follow the operating system. Existing profiles are
// untouched: once settings.json holds a language, that value always wins.
const SUPPORTED = new Set([
  "en",
  "de",
  "es",
  "fr",
  "ja",
  "ko",
  "pl",
  "pt",
  "ru",
  "tr",
  "zh-hans",
  "zh-hant",
]);

// Chromium reports locales like "de", "de-DE", "pt-BR", "zh-CN", "zh-TW".
function mapSystemLanguage(value) {
  if (typeof value !== "string") return "zh-hans";
  const locale = value.trim().toLowerCase().replace(/_/g, "-");
  if (!locale) return "zh-hans";
  if (locale.startsWith("zh")) {
    // Traditional Chinese is used in Taiwan, Hong Kong and Macau.
    return /-(tw|hk|mo)\b/.test(locale) ? "zh-hant" : "zh-hans";
  }
  const base = locale.split("-")[0];
  return SUPPORTED.has(base) ? base : "zh-hans";
}

module.exports = { mapSystemLanguage, SUPPORTED };
