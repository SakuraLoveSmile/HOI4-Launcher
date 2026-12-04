import React, { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  GripVertical,
  Link2,
  MoreHorizontal,
  Search,
  X,
} from "lucide-react";
import { useI18n } from "../../i18n.jsx";
import Menu from "../../ui/Menu.jsx";
import ModEmblem from "./ModEmblem.jsx";

// 当前播放集面板 (docs/ui-refactor/pages/mods.md 2.2). Dragging a grip or pressing the
// arrow buttons reorders the same queue the game will read; both go through
// member-order.mjs in App.
export default function PlaysetPanel({
  active,
  members,
  enabled,
  query,
  onQuery,
  onToggle,
  onRemove,
  onMove,
  onMoveTo,
  problemCount = 0,
  onOpenDeps,
  onAllOff,
  onEnableAll,
  enabledCount,
  menu,
  onMenu,
  playsetItems,
  onPlaysetSelect,
  onCloseMenu,
  onContextMenu,
  onDetail,
  busy,
  density = "list",
}) {
  const { t } = useI18n();
  const [confirmOn, setConfirmOn] = useState(false);
  const [dragging, setDragging] = useState(null);
  // One row per column is a tab stop; arrow keys walk the rows (a 398-mod library
  // would otherwise spend its whole tab order on rows).
  const [focusIndex, setFocusIndex] = useState(0);
  const pendingFocus = useRef(null);
  useEffect(() => {
    setConfirmOn(false);
  }, [active?.id]);
  useEffect(() => {
    const label = pendingFocus.current;
    if (!label) return;
    pendingFocus.current = null;
    const button = [...document.querySelectorAll("button")].find(
      (item) => item.getAttribute("aria-label") === label,
    );
    button?.focus();
  });
  const orderIndex = new Map(
    members.map((mod, position) => [mod.id, position]),
  );
  const visible = members.filter((mod) =>
    (mod.name + " " + (mod.tags || []).join(" "))
      .toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase()),
  );
  const disabledVisible = visible.filter((mod) => !enabled.has(mod.id));
  const move = (mod, delta) => {
    pendingFocus.current =
      (delta < 0 ? t("上移 {0}") : t("下移 {0}")).replace("{0}", mod.name);
    onMove(mod.id, delta);
  };
  return (
    <section className="mods-panel playset-members" aria-label={t("当前播放集")}>
      <div className="mods-panel__head">
        <div className="mods-panel__row">
          <h2 className="mods-panel__title">
            <span className="mods-panel__name" title={active?.name} translate="no">
              {active?.name}
            </span>
            <span className="mods-panel__count">
              {t("{0} / {1} 已启用", {
                0: enabledCount,
                1: members.length,
              })}
            </span>
          </h2>
          <div className="mods-panel__spacer" />
          {problemCount ? (
            <button
              type="button"
              className="pill pill-warn playset-problems"
              onClick={onOpenDeps}
            >
              {t("{0} 个问题", { 0: problemCount })}
            </button>
          ) : null}
          <div className="mods-head__anchor">
            <button
              type="button"
              className="ui-btn ui-btn--icon"
              aria-label={t("播放集操作")}
              aria-haspopup="menu"
              aria-expanded={menu}
              disabled={busy}
              onClick={() => onMenu(!menu)}
            >
              <MoreHorizontal aria-hidden="true" />
            </button>
            <Menu
              open={menu}
              items={playsetItems}
              label={t("播放集操作")}
              className="mods-menu"
              onSelect={onPlaysetSelect}
              onClose={onCloseMenu}
            />
          </div>
        </div>
        <div className="ui-search">
          <Search aria-hidden="true" />
          <input
            className="ui-field"
            aria-label={t("搜索当前播放集")}
            placeholder={t("搜索当前播放集")}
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
        <div className="mods-filter-note">
          <span>{t("加载顺序：拖动把手，或用 ↑ ↓ 调整")}</span>
          <div className="mods-panel__spacer" />
          {disabledVisible.length ? (
            <button
              type="button"
              className="ui-btn ui-btn--link"
              disabled={busy}
              onClick={() =>
                disabledVisible.length === 1
                  ? onEnableAll(disabledVisible.map((mod) => mod.id))
                  : setConfirmOn(true)
              }
            >
              {disabledVisible.length > 1
                ? t("启用 {0} 个模组", { 0: disabledVisible.length })
                : t("启用筛选结果")}
            </button>
          ) : null}
          <button
            type="button"
            className="ui-btn ui-btn--link"
            disabled={busy || !enabledCount}
            // Undoable: the toast that follows says how many were disabled (mods-safety 2).
            onClick={() => onAllOff()}
          >
            {t("全部停用（{0}）", { 0: enabledCount })}
          </button>
        </div>
        {confirmOn ? (
          <div className="playset-confirm">
            <span>
              {t("将启用当前筛选里的 {0} 个模组。", {
                0: disabledVisible.length,
              })}
            </span>
            <button
              type="button"
              className="ui-btn ui-btn--sm"
              onClick={() => {
                setConfirmOn(false);
                onEnableAll(disabledVisible.map((mod) => mod.id));
              }}
            >
              {t("启用全部")}
            </button>
            <button
              type="button"
              className="ui-btn ui-btn--sm"
              onClick={() => setConfirmOn(false)}
            >
              {t("取消")}
            </button>
          </div>
        ) : null}
      </div>
      <ol className="mods-panel__list" aria-label={t("当前播放集模组")}>
        {visible.map((mod, index) => (
          <li
            key={mod.id}
            className={
              "mods-row mod-row" + (density === "card" ? " mods-row--card" : "")
            }
            data-mod-id={mod.id}
            tabIndex={index === focusIndex ? 0 : -1}
            onFocus={() => setFocusIndex(index)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                const next =
                  event.key === "ArrowDown"
                    ? Math.min(index + 1, visible.length - 1)
                    : Math.max(index - 1, 0);
                setFocusIndex(next);
                const rows = event.currentTarget.parentElement?.children;
                rows?.[next]?.focus();
                return;
              }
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
            draggable
            onDragStart={() => setDragging(mod.id)}
            onDragOver={(event) => {
              if (dragging && dragging !== mod.id) event.preventDefault();
            }}
            onDrop={() => {
              if (dragging && dragging !== mod.id) onMoveTo(dragging, index);
              setDragging(null);
            }}
            onDragEnd={() => setDragging(null)}
            onContextMenu={(event) => onContextMenu(event, mod)}
          >
            <span className="mods-row__grip" aria-hidden="true">
              <GripVertical size={14} />
            </span>
            <span className="mods-row__index">{String(index + 1).padStart(2, "0")}</span>
            <span className="mods-row__cover">
              <ModEmblem mod={mod} index={index} />
            </span>
            <span className="mods-row__body">
              <span
                className={
                  "mods-row__name" + (enabled.has(mod.id) ? "" : " mods-row__name--off")
                }
                title={mod.name}
              >
                <button type="button" onClick={() => onDetail(mod)} translate="no">
                  {mod.name}
                </button>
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
            <span className="mods-row__actions">
              <button
                type="button"
                className="ui-btn ui-btn--icon ui-btn--sm"
                aria-label={t("上移 {0}", { 0: mod.name })}
                disabled={busy || orderIndex.get(mod.id) === 0}
                onClick={() => move(mod, -1)}
              >
                <ArrowUp aria-hidden="true" size={14} />
              </button>
              <button
                type="button"
                className="ui-btn ui-btn--icon ui-btn--sm"
                aria-label={t("下移 {0}", { 0: mod.name })}
                disabled={
                  busy || orderIndex.get(mod.id) === members.length - 1
                }
                onClick={() => move(mod, 1)}
              >
                <ArrowDown aria-hidden="true" size={14} />
              </button>
            </span>
            <button
              type="button"
              role="switch"
              className="ui-switch"
              aria-checked={enabled.has(mod.id)}
              aria-label={
                enabled.has(mod.id)
                  ? t("停用 {0}", { 0: mod.name })
                  : t("启用 {0}", { 0: mod.name })
              }
              disabled={busy || !mod.available}
              onClick={() => onToggle(mod.id)}
            >
              <span className="ui-switch__thumb" />
            </button>
            <button
              type="button"
              className="ui-btn ui-btn--icon ui-btn--sm"
              aria-label={t("从播放集移除 {0}", { 0: mod.name })}
              disabled={busy}
              onClick={() => onRemove(mod.id)}
            >
              <X aria-hidden="true" size={14} />
            </button>
          </li>
        ))}
      </ol>
      {!visible.length ? (
        <div className="mods-panel__empty">
          <p>{members.length ? t("没有符合筛选条件的模组。") : t("这个播放集还没有模组。")}</p>
        </div>
      ) : null}
    </section>
  );
}
