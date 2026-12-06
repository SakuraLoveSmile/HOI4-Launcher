import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, CornerDownLeft, Search } from "lucide-react";
import { useI18n } from "../i18n.jsx";
import { buildCommands } from "../features/palette/commands.js";
import { buildIndex, search } from "../features/palette/match.mjs";
import { toPinyinSync, warmIndex } from "../features/palette/pinyin.js";
import {
  nextRecent,
  recentIds,
  RECENT_PADDING,
} from "../features/palette/recent.mjs";
import "./palette.css";

const HINTS = [
  ["hh", "汉化 · 首字母"],
  ["hanhua", "汉化 · 全拼"],
  ["tno", "The New Order · 英文首字母"],
  ["qh", "切换"],
  ["ts", "调试"],
];

const GROUPS = {
  recent: "最近使用",
  actions: "操作",
  pages: "页面",
  playsets: "播放集",
  mods: "模组",
};

export default function CommandPalette({ app, open, onOpen, onClose }) {
  const { t, language } = useI18n();
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const [ready, setReady] = useState(0);
  const [index, setIndex] = useState([]);
  const [recent, setRecent] = useState([]);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const restoreRef = useRef(null);

  // Ctrl+K (⌘K in the browser preview on macOS) opens and closes the panel. It stays
  // out of the way while another dialog or drawer owns the screen.
  useEffect(() => {
    const onKey = (event) => {
      const combo = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k";
      if (!combo) return;
      if (!open && (app.modal || app.campaignReview || app.changesOpen)) return;
      event.preventDefault();
      if (!open) {
        restoreRef.current = document.activeElement;
        setQuery("");
        setCursor(0);
        onOpen?.();
      } else {
        onClose?.();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [app.modal, app.campaignReview, app.changesOpen, open]);


  // Build the index when the panel opens: labels first, then pinyin for the ones that
  // contain Chinese. Building once keeps typing free of dictionary lookups.
  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    const groups = buildCommands({
      ...app,
      t,
      api: app.api,
      sourceName: (source) =>
        source === "workshop"
          ? t("Steam 工坊")
          : source === "local"
            ? t("本地模组")
            : t("本地项目"),
    });
    const labels = groups.flatMap((group) =>
      group.entries.map((entry) => entry.text || entry.label),
    );
    warmIndex(labels).then(() => {
      if (!alive) return;
      setIndex(
        groups.map((group) => ({
          id: group.id,
          entries: group.entries.map((entry) => ({
            ...entry,
            index: buildIndex(entry.text || entry.label, toPinyinSync),
            extra: entry.text && entry.text !== entry.label
              ? buildIndex(entry.text, toPinyinSync)
              : null,
          })),
        })),
      );
      setReady((value) => value + 1);
    });
    return () => {
      alive = false;
    };
  }, [open, ready === 0 ? 0 : app.state, app.settings, app.triage]);

  // Focus the input as soon as the panel opens: keyboard users must be able to type
  // immediately, and Escape has to reach the panel's own handler.
  useEffect(() => {
    if (!open) return undefined;
    const timer = setTimeout(() => inputRef.current?.focus(), 0);
    // `close` is declared below (it restores focus); the effect must not reference it
    // before initialisation, so it closes through the owner and restores focus here.
    const onEscape = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onClose?.();
      const target = restoreRef.current;
      if (target?.focus) setTimeout(() => target.focus(), 0);
    };
    document.addEventListener("keydown", onEscape);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("keydown", onEscape);
    };
  }, [open]);

  const results = useMemo(() => {
    if (!index.length) return [];
    if (!query.trim()) {
      // Contract 3.5: remember this run's commands, newest first and unique. Pad to
      // four with the documented quick actions; entries that are not currently
      // available (for example Steam disconnected) are skipped.
      const entries = index.flatMap((group) => group.entries);
      const byId = new Map(entries.map((entry) => [entry.id, entry]));
      const ids = recentIds(
        recent,
        [
          ...RECENT_PADDING,
          app.active ? "playset." + app.active.id : "",
          "action.steam-updates",
        ],
        new Set(byId.keys()),
      );
      const items = ids.map((id) => byId.get(id)).filter(Boolean);
      return items.length ? [{ id: "recent", items }] : [];
    }
    const withExtra = index.map((group) => ({
      id: group.id,
      entries: group.entries.map((entry) =>
        entry.extra
          ? {
              ...entry,
              index: {
                ...entry.index,
                ini: entry.index.ini + entry.extra.ini,
                py: entry.index.py + entry.extra.py,
                words: [...(entry.index.words || []), ...(entry.extra.words || [])],
              },
            }
          : entry,
      ),
    }));
    const found = search(
      withExtra.map((group) => ({
        id: group.id,
        entries: group.entries.map((entry) => entry.index),
      })),
      query,
    ).map((group) => ({
      id: group.id,
      items: group.items.map((item) => withExtra.find((g) => g.id === group.id).entries[item.order]),
    }));
    if (found.length) return found;
    const term = query.trim();
    return [
      {
        id: "suggestion",
        items: [
          {
            id: "action.discover-search",
            label: t("在发现模组里搜索“{0}”", { 0: term }),
            icon: Search,
            group: "suggestion",
            run: () => app.openPage?.("discover", { search: term }),
          },
        ],
      },
    ];
  }, [index, query, recent, app.active, app.openPage, t]);

  const flat = useMemo(() => results.flatMap((group) => group.items), [results]);
  useEffect(() => {
    setCursor(0);
  }, [query]);

  const close = () => {
    onClose?.();
    const target = restoreRef.current;
    if (target?.focus) setTimeout(() => target.focus(), 0);
  };

  const run = async (entry) => {
    if (!entry) return;
    close();
    setRecent((previous) => nextRecent(previous, entry));
    await entry.run?.();
  };

  if (!open) return null;
  const showPinyinHint = language === "zh-hans" || language === "zh-hant";
  const active = flat[cursor];

  const onKeyDown = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (flat.length) setCursor((value) => (value + 1) % flat.length);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (flat.length) setCursor((value) => (value - 1 + flat.length) % flat.length);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      run(active);
    }
  };

  return (
    <div
      className="palette-scrim"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label={t("命令面板")}
        onKeyDown={onKeyDown}
      >
        <div className="palette__search">
          <Search aria-hidden="true" size={18} />
          <input
            ref={inputRef}
            className="palette__input"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-results"
            aria-activedescendant={active ? "palette-" + active.id : undefined}
            aria-label={t("搜索页面、模组、播放集或操作")}
            placeholder={t("搜索页面、模组、播放集或操作")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <button
            type="button"
            className="palette__esc"
            aria-label={t("关闭命令面板")}
            onClick={close}
          >
            <kbd>Esc</kbd>
          </button>
        </div>
        {showPinyinHint ? (
          <div className="palette__hints">
            <span>{t("拼音也能搜：")}</span>
            {HINTS.map(([code, note]) => (
              <button
                key={code}
                type="button"
                className="palette__hint"
                aria-pressed={query === code}
                onClick={() => setQuery(code)}
              >
                <code translate="no">{code}</code>
                <span>{t(note)}</span>
              </button>
            ))}
          </div>
        ) : null}
        <div className="palette__list" id="palette-results" role="listbox" aria-label={t("搜索结果")} ref={listRef}>
          {!query.trim() && !results.length ? (
            <p className="palette__empty">
              {t("输入关键词搜索页面、模组、播放集或操作。")}
            </p>
          ) : null}
          {query.trim() && results.some((group) => group.id === "suggestion") ? (
            <p className="palette__empty">{t("没有找到“{0}”。", { 0: query })}</p>
          ) : null}
          {results.map((group) => (
            <div key={group.id} className="palette__group">
              {GROUPS[group.id] ? (
                <p className="palette__group-title" role="presentation">
                  {t(GROUPS[group.id])}
                </p>
              ) : null}
              {group.items.map((entry) => {
                const mode = index
                  .find((item) => item.id === group.id)
                  ?.entries.find((item) => item.id === entry.id);
                const position = flat.indexOf(entry);
                return (
                  <button
                    key={entry.id}
                    id={"palette-" + entry.id}
                    type="button"
                    role="option"
                    aria-selected={position === cursor}
                    className={
                      "palette__item" + (position === cursor ? " is-active" : "")
                    }
                    onMouseEnter={() => setCursor(position)}
                    onClick={() => run(entry)}
                  >
                    <span className="palette__icon">
                      {entry.icon ? <entry.icon size={16} /> : null}
                    </span>
                    <span className="palette__text">
                      <span className="palette__label">{entry.label}</span>
                      {entry.sub ? (
                        <span className="palette__sub">{entry.sub}</span>
                      ) : null}
                    </span>
                    {entry.shortcut ? (
                      <kbd className="palette__kbd">{entry.shortcut}</kbd>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div className="palette__footer">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> {t("选择")}
          </span>
          <span>
            <kbd>Enter</kbd> {t("执行")}
          </span>
          <span>
            <kbd>Ctrl</kbd>
            <kbd>K</kbd> {t("任何页面都能打开")}
          </span>
          <span className="palette__footer-note">
            {t("中文按全拼或首字母，英文名按单词首字母")}
          </span>
        </div>
      </div>
    </div>
  );
}
