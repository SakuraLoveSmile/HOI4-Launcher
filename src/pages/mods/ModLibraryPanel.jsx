import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  LayoutList,
  List,
  Plus,
  Search,
  X,
} from "lucide-react";
import { useI18n } from "../../i18n.jsx";
import ModEmblem from "./ModEmblem.jsx";

const STEP = 60;

// 模组库面板 (docs/ui-refactor/pages/mods.md 2.1). Rows are 44 px by default; the card
// density shows a 44 px cover and two lines of text.
export default function ModLibraryPanel({
  // The dependency view owns the left column while it is open (mods-safety 4.2).
  hidden = false,
  density,
  onDensity,
  query,
  onQuery,
  source,
  onSource,
  status,
  onStatus,
  sort,
  onSort,
  visible,
  total,
  additions,
  onAdd,
  onAddAll,
  onDetail,
  onContextMenu,
  empty,
  libraryEmpty,
  onDiscover,
  category,
  onClearCategory,
}) {
  const { t, message } = useI18n();
  const [limit, setLimit] = useState(STEP);
  const sentinel = useRef(null);
  const list = useRef(null);
  useEffect(() => setLimit(STEP), [query, source, status, sort]);
  useEffect(() => {
    const target = sentinel.current;
    if (!target) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting))
        setLimit((value) => value + STEP);
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, [visible.length]);
  useEffect(() => {
    list.current?.scrollTo({ top: 0 });
  }, [query, source, status, sort]);
  const rows = visible.slice(0, limit);
  const sources = [
    ["all", t("全部")],
    ["workshop", t("Steam 工坊")],
    ["local", t("本地")],
  ];
  const statuses = [
    ["all", t("所有状态")],
    ["in", t("已在播放集")],
    ["out", t("未加入")],
    ["problem", t("有问题")],
  ];
  const sorts = [
    ["name-asc", t("名称 A → Z")],
    ["updated", t("最近更新")],
  ];

  if (hidden) return null;

  return (
    <section className="mods-panel playset-library" aria-label={t("模组库")}>
      <div className="mods-panel__head">
        <div className="mods-panel__row">
          <h2 className="mods-panel__title">
            {t("模组库")}
            <span className="ui-pill ui-pill--dim">{total}</span>
          </h2>
          <div className="mods-panel__spacer" />
          <div
            className="ui-segmented"
            role="group"
            aria-label={t("显示密度")}
          >
            <button
              type="button"
              className="ui-btn ui-btn--icon"
              aria-label={t("紧凑列表")}
              aria-pressed={density === "list"}
              onClick={() => onDensity("list")}
            >
              <List aria-hidden="true" />
            </button>
            <button
              type="button"
              className="ui-btn ui-btn--icon"
              aria-label={t("卡片列表")}
              aria-pressed={density === "card"}
              onClick={() => onDensity("card")}
            >
              <LayoutList aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="ui-search">
          <Search aria-hidden="true" />
          <input
            className="ui-field"
            aria-label={t("搜索模组库")}
            placeholder={t("搜索名称或标签")}
            value={query}
            onChange={(event) => onQuery(event.target.value)}
          />
          {query ? (
            <button
              type="button"
              className="ui-btn ui-btn--icon ui-search__clear"
              aria-label={t("清除搜索")}
              onClick={() => onQuery("")}
            >
              <X aria-hidden="true" />
            </button>
          ) : null}
        </div>
        <div className="mods-panel__row">
          <div className="ui-segmented" role="group" aria-label={t("模组来源")}>
            {sources.map(([value, label]) => (
              <button
                key={value}
                type="button"
                className="ui-segmented__item"
                aria-pressed={source === value}
                onClick={() => onSource(value)}
              >
                {label}
              </button>
            ))}
          </div>
          <select
            className="ui-select"
            aria-label={t("模组状态")}
            value={status}
            onChange={(event) => onStatus(event.target.value)}
          >
            {statuses.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <select
            className="ui-select"
            aria-label={t("排序")}
            value={sort}
            onChange={(event) => onSort(event.target.value)}
          >
            {sorts.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="mods-filter-note">
          <span>
            {t("显示 {0} / {1} 项", { 0: visible.length, 1: total })}
          </span>
          {category ? (
            <button
              type="button"
              className="ui-tag ui-tag--neutral"
              aria-label={t("清除类别筛选")}
              onClick={onClearCategory}
            >
              {t("类别：{0}", { 0: category })}
              <X aria-hidden="true" size={12} />
            </button>
          ) : null}
          <div className="mods-panel__spacer" />
          <button
            type="button"
            className="ui-btn ui-btn--link"
            disabled={!additions.length}
            onClick={onAddAll}
          >
            {additions.length > 1
              ? t("加入 {0} 个模组", { 0: additions.length })
              : t("加入筛选结果")}
          </button>
        </div>
      </div>
      {libraryEmpty ? (
        <div className="mods-panel__empty">
          <p>{t("模组库还没有模组。")}</p>
          <button
            type="button"
            className="ui-btn ui-btn--sm"
            onClick={onDiscover}
          >
            {t("发现模组")} →
          </button>
        </div>
      ) : rows.length ? (
        <ul className="mods-panel__list" aria-label={t("模组库列表")} ref={list}>
          {rows.map((mod, index) => (
            <li
              key={mod.id}
              className={
                "mods-row mod-row" + (density === "card" ? " mods-row--card" : "")
              }
              data-mod-id={mod.id}
              tabIndex={index === 0 ? 0 : -1}
              onKeyDown={(event) => {
                if (
                  event.key === "ContextMenu" ||
                  (event.key === "F10" && event.shiftKey)
                ) {
                  event.preventDefault();
                  const rect = event.currentTarget.getBoundingClientRect();
                  onContextMenu(
                    {
                      preventDefault() {},
                      clientX: rect.left + 24,
                      clientY: rect.top + 16,
                    },
                    mod,
                  );
                }
              }}
              onContextMenu={(event) => onContextMenu(event, mod)}
            >
              <span className="mods-row__cover">
                <ModEmblem mod={mod} index={index} />
              </span>
              <span className="mods-row__body">
                <span className="mods-row__name" title={mod.name}>
                  <button type="button" onClick={() => onDetail(mod)} translate="no">
                    {mod.name}
                  </button>
                </span>
                <span className="mods-row__meta">
                  {density === "card"
                    ? [
                        t(mod.source === "local" ? "本地" : "Steam"),
                        mod.supportedVersion || t("未声明版本"),
                        (mod.tags || []).join(" · "),
                      ]
                        .filter(Boolean)
                        .join(" · ")
                    : [
                        t(mod.source === "local" ? "本地" : "Steam"),
                        mod.supportedVersion || t("未声明版本"),
                      ].join(" · ")}
                </span>
                <span className="mods-row__tags">
                  {!mod.available ? (
                    <span className="ui-tag ui-tag--bad">{t("文件缺失")}</span>
                  ) : null}
                  {mod.compatibility === "different" ? (
                    <span className="ui-tag ui-tag--warn">{t("版本不匹配")}</span>
                  ) : null}
                </span>
              </span>
              {mod.inSet ? (
                <span className="mods-in-set" title={t("已在播放集")}>
                  <Check aria-hidden="true" size={16} />
                </span>
              ) : (
                <button
                  type="button"
                  className="mods-add"
                  aria-label={t("加入播放集 {0}", { 0: mod.name })}
                  onClick={() => onAdd(mod)}
                >
                  <Plus aria-hidden="true" size={15} />
                </button>
              )}
            </li>
          ))}
          <li ref={sentinel} aria-hidden="true" />
        </ul>
      ) : (
        <div className="mods-panel__empty empty-state">
          <h3>{t("没有找到匹配的模组")}</h3>
          <p>
            {empty.unfiltered
              ? t("模组库为空。")
              : t("当前筛选没有匹配项：{0}", {
                  0: empty.causes
                    .map((cause) =>
                      cause === "query"
                        ? t("名称搜索")
                        : cause === "source"
                          ? t("模组来源")
                          : t("模组状态"),
                    )
                    .join("、"),
                })}
          </p>
          {empty.canReset ? (
            <button
              type="button"
              className="ui-btn ui-btn--sm"
              onClick={() => {
                onQuery("");
                onSource("all");
                onStatus("all");
                onClearCategory();
              }}
            >
              {t("清除筛选")}
            </button>
          ) : null}
        </div>
      )}
    </section>
  );
}
