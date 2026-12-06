import React, {
  createContext,
  Fragment,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { pseudoText } from "./i18n-pseudo.mjs";
import {
  languages,
  availableLanguage,
  translate,
  translatedTemplate,
  translateMessage,
  formatDiagnostic,
  loadCatalog,
  hasCatalog,
} from "./i18n-runtime.mjs";
const Context = createContext(null);
const token = /\{(\d+)\}/g;

// Start fetching the user's most likely catalog while the renderer waits for
// the first state read, so choosing a language rarely waits on a chunk.
function systemLanguage() {
  if (typeof navigator === "undefined") return "";
  const value = String(
    navigator.languages?.[0] || navigator.language || "",
  ).toLowerCase();
  if (value.startsWith("zh"))
    return /-(tw|hk|mo)\b/.test(value) ? "zh-hant" : "zh-hans";
  const base = value.split("-")[0];
  return base && base !== "en" ? base : "";
}
const prefetch = systemLanguage();
if (prefetch) loadCatalog(prefetch);

// Pseudo locale (contract 14.2): development builds and the browser preview only.
// It never reaches the settings file, so no backend change is needed.
const pseudoAvailable = () => {
  if (typeof window === "undefined") return false;
  if (!window.launcher) return true;
  try {
    return window.launcher.getRuntimeInfo?.()?.packaged === false;
  } catch {
    return false;
  }
};

export function I18nProvider({ children }) {
  const [language, setLanguage] = useState("zh-hans");
  const [catalogVersion, setCatalogVersion] = useState(0);
  const pseudo = language === "pseudo" && pseudoAvailable();
  const effective = pseudo ? "en" : availableLanguage(language);
  useEffect(() => {
    if (hasCatalog(effective)) return undefined;
    let mounted = true;
    loadCatalog(effective).then((loaded) => {
      if (mounted && loaded) setCatalogVersion((value) => value + 1);
    });
    return () => {
      mounted = false;
    };
  }, [effective]);
  const context = useMemo(() => {
    const locale = languages.find((item) => item.id === effective).locale;
    const render = (text) => (pseudo ? pseudoText(text) : text);
    return {
      language: pseudo ? "pseudo" : effective,
      requestedLanguage: language,
      pseudoAvailable: pseudoAvailable(),
      locale,
      setLanguage,
      t: (key, values) => render(translate(effective, key, values)),
      message: (value, fallback) =>
        render(
          value && typeof value === "object"
            ? formatDiagnostic(effective, value, fallback ?? "")
            : translateMessage(effective, value ?? fallback),
        ),
      date: (value) => new Intl.DateTimeFormat(locale).format(new Date(value)),
    };
  }, [effective, language, catalogVersion, pseudo]);
  useEffect(() => {
    document.documentElement.lang = context.locale;
    document.title = context.t("IRONCLAD · 钢铁雄心 IV 启动器");
  }, [context]);
  return <Context.Provider value={context}>{children}</Context.Provider>;
}
export function useI18n() {
  const context = useContext(Context);
  if (!context) throw new Error("I18nProvider is required");
  return context;
}

// Rich values remain React nodes. Translation cannot turn user data into HTML
// or alter a mod/playset name that happens to match an interface label.
export function T({ id, values = [] }) {
  const { language } = useI18n();
  // Contract 14.2: the pseudo locale rewrites whatever this component would show.
  const source =
    language === "pseudo"
      ? translatedTemplate("en", id)
      : translatedTemplate(language, id);
  const translated = language === "pseudo" ? pseudoText(source) : source,
    result = [];
  let start = 0;
  for (const match of translated.matchAll(token)) {
    result.push(translated.slice(start, match.index));
    result.push(
      <Fragment key={`${match.index}:${match[1]}`}>
        {values[Number(match[1])]}
      </Fragment>,
    );
    start = match.index + match[0].length;
  }
  result.push(translated.slice(start));
  return <>{result}</>;
}
export function LanguagePanel({ settings, persist, busy }) {
  const { t, language, requestedLanguage, pseudoAvailable, setLanguage } =
    useI18n();
  return (
    <section className="panel settings-panel language-panel">
      <div className="section-heading">
        <h2>{t("启动器语言")}</h2>
      </div>
      <p className="section-description">
        {t("只改变启动器界面，不修改游戏语言、模组名称或预设内容。")}
      </p>
      <label className="game-option" data-setting="language">
        <span>{t("界面语言")}</span>
        <select
          aria-label={t("界面语言")}
          value={language}
          disabled={busy}
          onChange={(event) => {
            // Contract 14.2: the pseudo locale is a renderer-only check and is
            // never written to the settings file.
            if (event.target.value === "pseudo") return setLanguage("pseudo");
            return persist(
              {
                launcherPreferences: {
                  ...settings.launcherPreferences,
                  language: event.target.value,
                },
              },
              "界面语言已保存",
            );
          }}
        >
          {languages.map((item) => (
            <option
              value={item.id}
              key={item.id}
              lang={item.locale}
              translate="no"
            >
              {item.name}
            </option>
          ))}
          {pseudoAvailable ? (
            <option value="pseudo" key="pseudo" lang="en">
              {t("伪语言（长度 +40%）")}
            </option>
          ) : null}
        </select>
      </label>
      {language !== requestedLanguage && (
        <p role="status" className="inline-note">
          {t("所选语言暂不可用，当前显示英语。")}
        </p>
      )}
    </section>
  );
}
