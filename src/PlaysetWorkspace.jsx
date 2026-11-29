import React, { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  GripVertical,
  Layers3,
  ListFilter,
  ListMusic,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { useI18n, T } from "./i18n.jsx";
import { useRememberedView } from "./view-state.js";
import { bulkAddState } from "./bulk-add.mjs";
import { explainEmpty } from "./library-empty.mjs";
import "./playsets.css";

const playsetViewDefaults = {
  query: "",
  memberQuery: "",
  source: "all",
  status: "all",
  sort: "name",
  compact: false,
};

// A full library can hold hundreds of mods. Render a first screenful, then
// append the rest as the list is scrolled so paging in does not block the
// first paint, a click or a later page switch. Filtering resets the visible
// window: otherwise a shortened result keeps the old scroll offset and shows a
// half-empty list.
function useIncrementalList(resetKey, total, initial = 60, step = 60) {
  const [limit, setLimit] = useState(initial);
  const sentinel = useRef(null);
  const list = useRef(null);
  useEffect(() => {
    setLimit(initial);
    // The sentinel is unmounted once every match fits, so reset through the
    // list element rather than the sentinel.
    if (list.current) list.current.scrollTop = 0;
  }, [resetKey, initial]);
  useEffect(() => {
    const node = sentinel.current;
    if (!node) return undefined;
    const root = list.current || node.closest(".full-list");
    if (typeof IntersectionObserver === "undefined") {
      setLimit((value) => Math.min(total, value + step));
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting))
          setLimit((value) => Math.min(total, value + step));
      },
      { root, rootMargin: "480px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [limit, step, resetKey, total]);
  return [limit, sentinel, list];
}

export default function PlaysetWorkspace({
  settings,
  active,
  mods,
  members,
  busy,
  persist,
  addMembers,
  updateMods,
  toggleMod,
  moveMemberBy,
  moveMemberTo,
  removeMember,
  onCreate,
  onCopy,
  onRename,
  onDelete,
  onDetail,
  onContextMenu,
  Emblem,
  children,
}) {
  const { t, locale } = useI18n();
  const [view, setView] = useRememberedView(
    "playset-workspace",
    playsetViewDefaults,
  );
  const { query, memberQuery, source, status, sort, compact } = view;
  const setQuery = (query) => setView({ query });
  const setMemberQuery = (memberQuery) => setView({ memberQuery });
  const setSource = (source) => setView({ source });
  const setStatus = (status) => setView({ status });
  const setSort = (sort) => setView({ sort });
  const setCompact = (compact) => setView({ compact });
  const [libraryStop, setLibraryStop] = useState("");
  const [memberStop, setMemberStop] = useState("");
  const [disableAll, setDisableAll] = useState(false);
  const [addAll, setAddAll] = useState(false);
  const [enableAll, setEnableAll] = useState(false);
  // A pending confirmation describes one playset's count; switching playsets
  // would leave that number attached to the wrong collection.
  useEffect(() => {
    setDisableAll(false);
    setAddAll(false);
    setEnableAll(false);
  }, [active.id]);
  const order = active.modOrder || active.modIds;
  const positions = new Map(order.map((id, index) => [id, index]));
  const enabled = new Set(active.modIds);
  const matches = (mod, text) =>
    `${mod.name} ${mod.originalName || ""} ${mod.remoteId || ""} ${(mod.tags || []).join(" ")}`
      .toLocaleLowerCase(locale)
      .includes(text.trim().toLocaleLowerCase(locale));
  const inStatus = (mod, value) =>
    value === "all" ||
    (value === "unadded" && !positions.has(mod.id)) ||
    (value === "enabled" && enabled.has(mod.id)) ||
    (value === "unavailable" && !mod.available) ||
    (value === "incompatible" && mod.compatibility === "different");
  const inSource = (mod, value) => value === "all" || value === mod.source;
  const library = mods
    .filter(
      (mod) =>
        inSource(mod, source) && matches(mod, query) && inStatus(mod, status),
    )
    .sort((a, b) =>
      sort === "source"
        ? a.source.localeCompare(b.source) ||
          a.name.localeCompare(b.name, locale)
        : (sort === "name-desc" ? -1 : 1) *
          a.name.localeCompare(b.name, locale),
    );
  // An empty library has three possible causes, and the advice has to name the right
  // one: retyping the name cannot undo a status filter, and switching the source tab
  // cannot undo a name search (measured in round 41).
  const empty = explainEmpty({
    query,
    source,
    status,
    countWith: (patch) =>
      mods.filter(
        (mod) =>
          inSource(mod, patch.source ?? source) &&
          matches(mod, patch.query ?? query) &&
          inStatus(mod, patch.status ?? status),
      ).length,
  });
  const visibleMembers = members.filter((mod) => matches(mod, memberQuery));
  // The remembered row may have been filtered away; fall back to the first row so
  // each column always offers exactly one entry point from the keyboard.
  const libraryStopId = library.some((mod) => mod.id === libraryStop)
    ? libraryStop
    : library[0]?.id;
  const memberStopId = visibleMembers.some((mod) => mod.id === memberStop)
    ? memberStop
    : visibleMembers[0]?.id;
  const additions = library.filter(
    (mod) => mod.available && !positions.has(mod.id),
  );
  // "加入筛选结果" turns the whole filtered set into enabled members in one click.
  // With the default filter that is 349 of 395 mods in a single press: the button
  // named no count and asked nothing, so one stray click decided what the next
  // launch would load. The count is in the label (decidable before the press) and
  // anything above a handful asks for confirmation, matching bulk disable.
  const bulk = bulkAddState(additions.length);
  const enableIds = new Set(
    visibleMembers.filter((mod) => mod.available).map((mod) => mod.id),
  );
  // The mirror image of 加入筛选结果: how many *currently visible* members a single
  // press of 启用筛选结果 would enable. Same threshold, same wording rule.
  const enableCount = visibleMembers.filter(
    (mod) => mod.available && !enabled.has(mod.id),
  ).length;
  const enableBulk = bulkAddState(enableCount);
  const [libraryLimit, librarySentinel, libraryList] = useIncrementalList(
    `${query}\n${source}\n${status}\n${sort}`,
    library.length,
  );
  const [memberLimit, memberSentinel, memberList] = useIncrementalList(
    memberQuery,
    visibleMembers.length,
  );

  function search(value, onChange, label, clearLabel) {
    return (
      <div className="search-input">
        <Search size={15} aria-hidden="true" />
        <input
          aria-label={label}
          placeholder={label}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        {value && (
          <button aria-label={clearLabel} onClick={() => onChange("")}>
            <X size={14} />
          </button>
        )}
      </div>
    );
  }

  // Roving tab index: a list of hundreds of mods cannot put every row and every
  // row action in the tab order — 398 mods made the tab order 459 stops long,
  // so the playset column on the right was unreachable without hundreds of
  // presses. One row per column is a tab stop; arrow keys walk the rows and
  // then Tab reaches that row's actions.
  function moveRowFocus(event, mod, member) {
    const ids = (member ? visibleMembers : library).map((item) => item.id);
    const current = ids.indexOf(mod.id);
    const target =
      event.key === "ArrowDown" || event.key === "PageDown"
        ? Math.min(
            ids.length - 1,
            current + (event.key === "PageDown" ? 10 : 1),
          )
        : event.key === "ArrowUp" || event.key === "PageUp"
          ? Math.max(0, current - (event.key === "PageUp" ? 10 : 1))
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? ids.length - 1
              : -1;
    if (target < 0) return false;
    event.preventDefault();
    const list = member ? memberList : libraryList;
    const node = list.current?.querySelectorAll(".mod-row")[target];
    if (!node) return true;
    (member ? setMemberStop : setLibraryStop)(ids[target]);
    node.focus();
    node.scrollIntoView({ block: "nearest" });
    return true;
  }

  function row(mod, index, member) {
    const position = positions.get(mod.id);
    const added = positions.has(mod.id);
    const stop = member ? memberStopId : libraryStopId;
    const inTabOrder = stop === mod.id;
    return (
      <div
        key={mod.id}
        data-mod-id={mod.id}
        className={`mod-row ${member && enabled.has(mod.id) ? "is-enabled" : ""}`}
        tabIndex={inTabOrder ? 0 : -1}
        aria-haspopup={onContextMenu ? "menu" : undefined}
        onFocus={() => (member ? setMemberStop : setLibraryStop)(mod.id)}
        onContextMenu={(event) => {
          if (!onContextMenu) return;
          event.preventDefault();
          onContextMenu(event, mod);
        }}
        onKeyDown={(event) => {
          if (moveRowFocus(event, mod, member)) return;
          if (
            onContextMenu &&
            (event.key === "ContextMenu" ||
              (event.shiftKey && event.key === "F10"))
          ) {
            event.preventDefault();
            event.stopPropagation();
            onContextMenu(event, mod);
          }
        }}
        draggable={member && !busy}
        onDragStart={(event) => {
          event.dataTransfer.setData(
            "application/x-ironclad-member",
            JSON.stringify({ playset: active.id, id: mod.id }),
          );
          event.dataTransfer.effectAllowed = "move";
        }}
        onDragOver={(event) => {
          if (
            member &&
            !busy &&
            event.dataTransfer.types.includes("application/x-ironclad-member")
          )
            event.preventDefault();
        }}
        onDrop={(event) => {
          event.preventDefault();
          if (!member || busy) return;
          try {
            const value = JSON.parse(
              event.dataTransfer.getData("application/x-ironclad-member"),
            );
            if (
              value.playset === active.id &&
              positions.has(value.id) &&
              value.id !== mod.id
            )
              moveMemberTo(value.id, position);
          } catch {
            /* Ignore unrelated drag payloads. */
          }
        }}
      >
        {member && (
          <div className="playset-order">
            <GripVertical size={12} aria-hidden="true" />
            <span>{position + 1}</span>
            <div>
              <button
                aria-label={t("上移 {0}", { 0: mod.name })}
                tabIndex={inTabOrder ? 0 : -1}
                disabled={busy || position === 0}
                onClick={() => moveMemberBy(mod.id, -1)}
              >
                <ArrowUp size={12} />
              </button>
              <button
                aria-label={t("下移 {0}", { 0: mod.name })}
                tabIndex={inTabOrder ? 0 : -1}
                disabled={busy || position === order.length - 1}
                onClick={() => moveMemberBy(mod.id, 1)}
              >
                <ArrowDown size={12} />
              </button>
            </div>
          </div>
        )}
        <Emblem mod={mod} index={index} />
        <div className="mod-info">
          <h3 title={mod.name}>
            <button
              className="mod-name-button"
              tabIndex={inTabOrder ? 0 : -1}
              onClick={() => onDetail(mod)}
            >
              {mod.name}
            </button>
          </h3>
          <div className="mod-meta">
            <span>
              {mod.source === "workshop"
                ? "Steam"
                : mod.source === "pdx"
                  ? "Paradox Mods"
                  : t("本地模组")}
            </span>
            <span>·</span>
            <span>{mod.supportedVersion || t("未声明版本")}</span>
          </div>
          <div className="playset-row-status">
            {!mod.available ? (
              <span className="compatibility-warning">
                <T id="文件缺失" />
              </span>
            ) : mod.compatibility === "different" ? (
              <span className="compatibility-warning">
                <T id="版本不匹配" />
              </span>
            ) : (
              <span>{mod.version || t("文件可用")}</span>
            )}
          </div>
        </div>
        {member ? (
          <>
            <button
              type="button"
              role="switch"
              className="toggle"
              aria-checked={enabled.has(mod.id)}
              aria-label={`${enabled.has(mod.id) ? t("停用") : t("启用")} ${mod.name}`}
              tabIndex={inTabOrder ? 0 : -1}
              disabled={busy || (!mod.available && !enabled.has(mod.id))}
              onClick={() => toggleMod(mod.id)}
            >
              <span />
            </button>
            <button
              className="playset-row-action"
              aria-label={t("从播放集移除 {0}", { 0: mod.name })}
              title={t("从播放集移除 {0}", { 0: mod.name })}
              tabIndex={inTabOrder ? 0 : -1}
              disabled={busy}
              onClick={() => removeMember(mod.id)}
            >
              <X size={17} />
            </button>
          </>
        ) : (
          <button
            className={`playset-row-action ${added ? "is-added" : ""}`}
            aria-label={t(added ? "已在播放集 {0}" : "加入播放集 {0}", {
              0: mod.name,
            })}
            title={t(added ? "已在播放集 {0}" : "加入播放集 {0}", {
              0: mod.name,
            })}
            tabIndex={inTabOrder ? 0 : -1}
            disabled={busy || added || !mod.available}
            onClick={() => addMembers([mod.id])}
          >
            {added ? <Check size={18} /> : <Plus size={20} />}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className={`playset-workspace ${compact ? "is-compact" : ""}`}>
      <section className="playset-toolbar">
        <label className="toolbar-label" htmlFor="active-playset">
          <ListMusic size={19} />
          <T id="播放集" />
        </label>
        <select
          id="active-playset"
          aria-label={t("编辑模组播放集")}
          value={active.id}
          disabled={busy}
          onChange={(event) =>
            persist({ activePlaysetId: event.target.value }, "已切换模组播放集")
          }
        >
          {settings.playsets.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
        <button
          className="button subtle"
          disabled={busy || settings.playsets.length >= 100}
          onClick={onCreate}
        >
          <Plus size={15} />
          <T id="新建播放集" />
        </button>
        <div className="playset-actions">
          {[
            [Copy, "复制当前播放集", onCopy],
            [Pencil, "重命名当前播放集", onRename],
            [Trash2, "删除当前播放集", onDelete],
          ].map(([Icon, label, action]) => (
            <button
              key={label}
              className="icon-button"
              aria-label={t(label)}
              title={t(label)}
              onClick={action}
              disabled={
                busy ||
                (label === "删除当前播放集" && settings.playsets.length <= 1) ||
                (label === "复制当前播放集" && settings.playsets.length >= 100)
              }
            >
              <Icon size={16} />
            </button>
          ))}
        </div>
        <button
          className="button subtle playset-density"
          aria-pressed={compact}
          onClick={() => setCompact(!compact)}
        >
          <ListFilter size={15} />
          <T id="简化显示" />
        </button>
      </section>
      {children}
      <div className="playset-columns">
        <section className="panel playset-library" aria-label={t("已识别模组")}>
          <header className="playset-panel-heading">
            <h2>
              <Layers3 size={17} />
              <T id="已识别模组" />
              <span>{mods.length}</span>
            </h2>
          </header>
          <div className="playset-search">
            {search(query, setQuery, t("搜索模组"), t("清空搜索"))}
          </div>
          <div className="playset-library-controls">
            <div
              className="source-tabs"
              role="group"
              aria-label={t("模组来源")}
            >
              {[
                ["all", t("全部模组")],
                ["workshop", t("创意工坊")],
                ["pdx", "Paradox Mods"],
                ["local", t("本地")],
              ].map(([value, label]) => (
                <button
                  key={value}
                  className={source === value ? "selected" : ""}
                  aria-pressed={source === value}
                  onClick={() => setSource(value)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="playset-filters">
              <select
                aria-label={t("模组状态筛选")}
                value={status}
                onChange={(event) => setStatus(event.target.value)}
              >
                {[
                  ["all", "所有状态"],
                  ["unadded", "未加入播放集"],
                  ["enabled", "已启用"],
                  ["unavailable", "文件缺失"],
                  ["incompatible", "版本不匹配"],
                ].map(([value, label]) => (
                  <option key={value} value={value}>
                    {t(label)}
                  </option>
                ))}
              </select>
              <select
                aria-label={t("模组库排序")}
                value={sort}
                onChange={(event) => setSort(event.target.value)}
              >
                {[
                  ["name", "名称 A → Z"],
                  ["name-desc", "名称 Z → A"],
                  ["source", "按来源"],
                ].map(([value, label]) => (
                  <option key={value} value={value}>
                    {t(label)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="playset-list-summary">
            <span>
              <T id="模组名称 " />
              <T id="/ {0} 项" values={[library.length]} />
            </span>
            <button
              disabled={busy || !additions.length}
              onClick={() =>
                bulk.confirm
                  ? setAddAll(true)
                  : addMembers(additions.map((mod) => mod.id))
              }
            >
              <Plus size={13} />
              {/* The count has to be visible before the press: this button can add
                  hundreds of mods at once. Both ids stay literal so the i18n
                  coverage check can see every string used in JSX. */}
              {bulk.showCount ? (
                <T id="加入 {0} 个模组" values={[bulk.count]} />
              ) : (
                <T id="加入筛选结果" />
              )}
            </button>
          </div>
          {addAll && (
            <div
              className="playset-confirm"
              role="alertdialog"
              aria-label={t("加入模组")}
            >
              <span>
                <T
                  id="将把筛选出的 {0} 个模组加入当前播放集并启用；之后仍可逐项停用。"
                  values={[additions.length]}
                />
              </span>
              <div>
                <button
                  className="button subtle"
                  disabled={busy}
                  onClick={() => setAddAll(false)}
                >
                  <T id="取消" />
                </button>
                <button
                  className="button primary"
                  disabled={busy}
                  onClick={() => {
                    setAddAll(false);
                    addMembers(additions.map((mod) => mod.id));
                  }}
                >
                  <T id="加入这些模组" />
                </button>
              </div>
            </div>
          )}
          <div className="mod-list full-list" ref={libraryList}>
            {library
              .slice(0, libraryLimit)
              .map((mod, index) => row(mod, index, false))}
            {library.length > libraryLimit && (
              <div ref={librarySentinel} className="list-sentinel" />
            )}
            {!library.length && (
              <div className="empty-state">
                <Layers3 size={30} />
                <h3>{mods.length ? t("没有找到匹配的模组") : t("模组库")}</h3>
                {/* Name the filter that actually emptied the list, so the advice can be
                    followed: "试试其他名称，或切换模组来源" is useless when the status
                    select is what hides every row. */}
                <p>
                  {!mods.length
                    ? t(
                        "在 Steam 订阅模组或添加本地 .mod 文件后，点击刷新资料。",
                      )
                    : empty.unfiltered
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
                {empty.canReset && (
                  <button
                    className="button subtle"
                    disabled={busy}
                    onClick={() =>
                      setView({ query: "", source: "all", status: "all" })
                    }
                  >
                    <X size={14} />
                    <T id="清除筛选" />
                  </button>
                )}
              </div>
            )}
          </div>
        </section>
        <section
          className="panel playset-members"
          aria-label={t("当前播放集模组")}
        >
          <header className="playset-panel-heading">
            <h2>
              <ListMusic size={17} />
              <T id="当前播放集模组" />
              <span>{members.length}</span>
            </h2>
            <span className="playset-enabled-count">
              <T
                id="{0} / {1} 已启用"
                values={[enabled.size, members.length]}
              />
            </span>
          </header>
          <div className="playset-search">
            {search(
              memberQuery,
              setMemberQuery,
              t("搜索当前播放集"),
              t("清空播放集搜索"),
            )}
          </div>
          <p className="playset-order-hint">
            <GripVertical size={14} />
            <T id="拖动行或使用箭头调整顺序" />
          </p>
          <div className="playset-list-summary">
            <span>
              <T id="模组名称 " />
              <T id="/ {0} 项" values={[visibleMembers.length]} />
            </span>
            <div>
              <button
                disabled={
                  busy ||
                  !visibleMembers.some(
                    (mod) => mod.available && !enabled.has(mod.id),
                  )
                }
                onClick={() =>
                  enableBulk.confirm
                    ? setEnableAll(true)
                    : updateMods(
                        order.filter(
                          (id) => enabled.has(id) || enableIds.has(id),
                        ),
                      )
                }
              >
                {/* Mirror of 加入筛选结果: enabling hundreds of rows is the same
                    magnitude of change, so the count belongs in the label and a
                    large change asks first. Measured in round 31: a single press
                    enabled 395 rows with no count and no confirmation, while the
                    mirror-image button states 349 and confirms. */}
                {enableBulk.showCount ? (
                  <T id="启用 {0} 个模组" values={[enableBulk.count]} />
                ) : (
                  <T id="启用筛选结果" />
                )}
              </button>
              <button
                disabled={busy || !enabled.size}
                onClick={() => setDisableAll(true)}
              >
                <T id="全部停用" />
              </button>
            </div>
          </div>
          {disableAll && (
            <div
              className="playset-confirm"
              role="alertdialog"
              aria-label={t("停用全部模组")}
            >
              <span>
                <T
                  id="将停用当前播放集的 {0} 个模组；顺序保留，可重新逐项启用。"
                  values={[enabled.size]}
                />
              </span>
              <div>
                <button
                  className="button subtle"
                  disabled={busy}
                  onClick={() => setDisableAll(false)}
                >
                  <T id="取消" />
                </button>
                <button
                  className="button primary"
                  disabled={busy}
                  onClick={() => {
                    setDisableAll(false);
                    updateMods([]);
                  }}
                >
                  <T id="停用全部" />
                </button>
              </div>
            </div>
          )}
          {enableAll && (
            <div
              className="playset-confirm"
              role="alertdialog"
              aria-label={t("启用筛选结果")}
            >
              <span>
                <T
                  id="将启用筛选出的 {0} 个模组；顺序不变，可随时重新停用。"
                  values={[enableCount]}
                />
              </span>
              <div>
                <button
                  className="button subtle"
                  disabled={busy}
                  onClick={() => setEnableAll(false)}
                >
                  <T id="取消" />
                </button>
                <button
                  className="button primary"
                  disabled={busy}
                  onClick={() => {
                    setEnableAll(false);
                    updateMods(
                      order.filter(
                        (id) => enabled.has(id) || enableIds.has(id),
                      ),
                    );
                  }}
                >
                  <T id="启用筛选结果" />
                </button>
              </div>
            </div>
          )}
          <div className="mod-list full-list" ref={memberList}>
            {visibleMembers
              .slice(0, memberLimit)
              .map((mod, index) => row(mod, index, true))}
            {visibleMembers.length > memberLimit && (
              <div ref={memberSentinel} className="list-sentinel" />
            )}
            {!visibleMembers.length && (
              <div className="empty-state">
                <ListMusic size={30} />
                <h3>
                  {members.length
                    ? t("没有找到匹配的模组")
                    : t("此播放集暂无模组")}
                </h3>
                <p>
                  {members.length
                    ? t("试试其他名称，或清空搜索。")
                    : t("点击左侧的加号，将模组加入当前播放集。")}
                </p>
              </div>
            )}
          </div>
        </section>
      </div>
      <div className="panel-footnote">
        <ShieldCheck size={15} />
        <T id="播放集会自动保存；点击启动游戏时应用模组，并备份原有加载配置。" />
      </div>
    </div>
  );
}
