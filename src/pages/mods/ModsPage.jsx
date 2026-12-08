import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronDown,
  Download,
  FolderInput,
  GitBranch,
  GripVertical,
  Image as ImageIcon,
  LayoutList,
  Link2,
  List,
  ListFilter,
  Map as MapIcon,
  MoreHorizontal,
  Music,
  Plus,
  ScanSearch,
  Search,
  SlidersHorizontal,
  TriangleAlert,
  Type,
  Upload,
  X,
} from "lucide-react";
import { useI18n } from "../../i18n.jsx";
import { api } from "../../app/env.js";
import { useRememberedView } from "../../view-state.js";
import { bulkAddState } from "../../bulk-add.mjs";
import { explainEmpty } from "../../library-empty.mjs";
import { analyzeDeps, resolveReferences } from "../../features/deps/deps.mjs";
import { suggestOrder } from "../../features/deps/suggest-order.mjs";
import { CATEGORY_ICONS } from "../../mod-category.mjs";
import { CATEGORY_LABELS } from "../../features/deps/labels.mjs";
import { flashElement } from "../../ui/flash.js";
import ModThumbnail from "../../ModThumbnail.jsx";
import PlaysetSnapshots from "../../PlaysetSnapshots.jsx";
import ModCoverage from "../../ModCoverage.jsx";
import Button from "../../ui/Button.jsx";
import Menu from "../../ui/Menu.jsx";
import Segmented from "../../ui/Segmented.jsx";
import Select from "../../ui/Select.jsx";
import Pill from "../../ui/Pill.jsx";
import Tag from "../../ui/Tag.jsx";
import Callout from "../../ui/Callout.jsx";
import Dialog from "../../ui/Dialog.jsx";
import Drawer from "../../ui/Drawer.jsx";
import ImportExportDialogs from "./ImportExportDialogs.jsx";
import AdoptDialog from "./AdoptDialog.jsx";
import "./mods.css";

// 模组管理 (docs/ui-refactor/pages/mods.md, features/mods-safety.md).
//
// The page is a two-column workspace: 模组库 on the left, 当前播放集 on the right,
// plus the 依赖与顺序 view that replaces the library while it is open.  Everything
// that mutates a playset goes through the helpers the app bag already owns, so undo
// records and toasts stay worded in one place (mods-safety 2).
const LIBRARY_ICON = {
  Map: MapIcon,
  Type,
  SlidersHorizontal,
  Music,
  Image: ImageIcon,
};

const MODS_VIEW_DEFAULTS = {
  query: "",
  memberQuery: "",
  source: "all",
  status: "all",
  category: "",
  sort: "name-asc",
  density: "compact",
};

const ROW_MOVE_KEYS = [
  "ArrowDown",
  "ArrowUp",
  "Home",
  "End",
  "PageDown",
  "PageUp",
];

function focusRow(container, id) {
  const node = container?.querySelector?.(`li[data-mod-id="${id}"]`);
  node?.focus?.();
  node?.scrollIntoView?.({ block: "nearest" });
}

export default function ModsPage({ app }) {
  const { t, locale } = useI18n();
  const {
    active,
    addMembers,
    applyMemberOrder,
    coverageReport,
    depsOpen,
    isBusy,
    launchChanges,
    launchPending,
    members,
    modOrder,
    mods,
    moveMemberBy,
    moveMemberTo,
    moveMemberRelative,
    openModal,
    openPage,
    pageParams,
    perform,
    removeMember,
    selected,
    setCoverageReport,
    setDepsOpen,
    setDetailMod,
    setModal,
    setModContext,
    setPageActions,
    setState,
    settings,
    state,
    toggleMod,
    updateMods,
  } = app;

  const [view, updateView] = useRememberedView("mods-page", MODS_VIEW_DEFAULTS);
  const [ioOpen, setIoOpen] = useState(false);
  const [ioMode, setIoMode] = useState(null);
  const [adoptOpen, setAdoptOpen] = useState(false);
  const [setMenuOpen, setSetMenuOpen] = useState(false);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [suggestMode, setSuggestMode] = useState("fix");
  const [libraryStop, setLibraryStop] = useState(null);
  const [memberStop, setMemberStop] = useState(null);
  // Reordering with a pointer: which row is being dragged, where it would land (and
  // on which side), and whether the list is auto-scrolling while the pointer sits
  // near an edge. The insertion line and the write come from the same value.
  const [draggingId, setDraggingId] = useState(null);
  const [dropHint, setDropHint] = useState(null);
  const autoScrollRef = useRef({ raf: 0, dir: 0 });
  // The dragged id lives in a ref too: dragstart and drop can be dispatched in the
  // same task, before React has re-rendered the state set by dragstart.
  const draggingRef = useRef(null);
  const libraryListRef = useRef(null);
  const memberListRef = useRef(null);

  const modOrderIds = modOrder || [];
  const modsList = mods || [];
  const memberList = members || [];
  const playsets = settings?.playsets || [];
  const enabledIds = selected || new Set();
  const playsetName = active?.name || "";
  const gameVersion = state?.game?.version || "";

  // ------- library filters -----------------------------------------------------
  const matches = (mod, text) => {
    if (!text) return true;
    const haystack = [
      mod.name,
      mod.originalName,
      mod.remoteId,
      ...(mod.tags || []),
    ]
      .filter(Boolean)
      .join(" ")
      .toLocaleLowerCase(locale);
    return haystack.includes(text.toLocaleLowerCase(locale));
  };
  const inSource = (mod, value) =>
    value === "all"
      ? true
      : value === "workshop"
        ? mod.source === "workshop"
        : value === "local"
          ? mod.source === "local"
          : true;
  const inStatus = (mod, value) => {
    if (value === "in") return modOrderIds.includes(mod.id);
    if (value === "out") return !modOrderIds.includes(mod.id);
    if (value === "problem")
      return !mod.available || mod.compatibility === "different";
    return true;
  };
  const inCategory = (mod, value) => !value || mod.category === value;

  const filtered = useMemo(() => {
    const list = modsList.filter(
      (mod) =>
        inSource(mod, view.source) &&
        inStatus(mod, view.status) &&
        inCategory(mod, view.category) &&
        matches(mod, view.query),
    );
    const sorted = [...list];
    const collator = (left, right) =>
      String(left.name || "").localeCompare(String(right.name || ""), locale);
    if (view.sort === "updated")
      sorted.sort(
        (left, right) =>
          (right.installedRevision || 0) - (left.installedRevision || 0) ||
          collator(left, right),
      );
    else sorted.sort(collator);
    return sorted;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modsList, view, modOrderIds, locale]);

  const empty = useMemo(() => {
    const countWith = (patch) => {
      const next = { ...view, ...patch };
      return modsList.filter(
        (mod) =>
          inSource(mod, next.source) &&
          inStatus(mod, next.status) &&
          inCategory(mod, next.category) &&
          matches(mod, next.query),
      ).length;
    };
    return explainEmpty({
      countWith,
      query: view.query,
      source: view.source,
      status: view.status,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modsList, view, modOrderIds]);

  const visibleMembers = memberList.filter((mod) =>
    matches(mod, view.memberQuery),
  );

  // ------- dependency model ----------------------------------------------------
  const orderedMembers = useMemo(
    () =>
      memberList.map((mod) => ({
        ...mod,
        enabled: enabledIds.has(mod.id),
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [memberList, selected],
  );
  const depsModel = useMemo(
    () =>
      analyzeDeps({
        members: orderedMembers,
        library: modsList,
        addedIds: (launchChanges?.items || [])
          .filter((item) => item.kind === "added")
          .map((item) => item.id),
      }),
    [orderedMembers, modsList, launchChanges],
  );
  const problemCount = depsModel.problems.count;
  const suggestion = useMemo(() => {
    if (!suggestOpen) return null;
    const resolver = resolveReferences(
      modsList.length ? modsList : orderedMembers,
    );
    const references = new Map(
      orderedMembers.map((mod) => [
        mod.id,
        (mod.dependencies || [])
          .map((name) => resolver.resolve(name)?.id)
          .filter((id) => id && id !== mod.id),
      ]),
    );
    return suggestOrder({
      members: orderedMembers,
      references,
      mode: suggestMode,
    });
  }, [suggestOpen, suggestMode, orderedMembers, modsList]);

  const versionNotes = memberList.filter(
    (mod) => mod.available && mod.compatibility === "different",
  );

  // ------- title row -----------------------------------------------------------
  const live = useRef({});
  live.current = {
    active,
    perform,
    state,
    setState,
    coverageReport,
    setCoverageReport,
    openTriage: () => openPage("triage"),
    openTransfer: (id) => {
      setIoOpen(false);
      setIoMode(id);
    },
    openAdopt: () => setAdoptOpen(true),
  };
  const ioItems = [
    {
      id: "official",
      label: t("导入官方播放集"),
      icon: FolderInput,
    },
    { id: "json", label: t("从 JSON 导入"), icon: Upload },
    { divider: true, id: "io-divider" },
    {
      id: "export",
      label: t("导出当前播放集（JSON）"),
      icon: Download,
    },
  ];
  useEffect(() => {
    if (!setPageActions) return;
    const runPerform = (...args) => live.current.perform(...args);
    setPageActions(
      <div className="mods-actions">
        <div className="mods-io">
          <Button
            variant="secondary"
            icon={ArrowUpDown}
            aria-haspopup="menu"
            aria-expanded={ioOpen}
            disabled={isBusy}
            onClick={() => setIoOpen((value) => !value)}
          >
            {t("导入 / 导出")}
            <ChevronDown size={12} aria-hidden="true" />
          </Button>
          <Menu
            open={ioOpen}
            onClose={() => setIoOpen(false)}
            onSelect={(id) => live.current.openTransfer(id)}
            items={ioItems}
            label={t("导入 / 导出")}
            className="mods-menu"
          />
        </div>
        <PlaysetSnapshots
          api={api}
          state={live.current.state}
          active={live.current.active}
          busy={isBusy || launchPending}
          perform={runPerform}
          onState={live.current.setState}
          Dialog={Dialog}
        />
        <ModCoverage
          api={api}
          state={live.current.state}
          active={live.current.active}
          busy={isBusy || launchPending}
          perform={runPerform}
          Dialog={Dialog}
          report={live.current.coverageReport}
          setReport={live.current.setCoverageReport}
        />
        <Button
          variant="secondary"
          icon={ScanSearch}
          disabled={isBusy}
          onClick={() => live.current.openTriage()}
        >
          {t("找出导致崩溃的模组")}
        </Button>
        {api.adoptMods ? (
          <Button
            variant="secondary"
            icon={GitBranch}
            disabled={isBusy || launchPending}
            onClick={() => live.current.openAdopt()}
          >
            {t("收入仓库")}
          </Button>
        ) : null}
      </div>,
    );
    return () => setPageActions(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    t,
    setPageActions,
    isBusy,
    launchPending,
    ioOpen,
    state,
    active,
    coverageReport,
  ]);

  // Menus close when the pointer goes anywhere else (ui/Menu only owns the keyboard).
  useEffect(() => {
    if (!ioOpen && !setMenuOpen) return;
    const onPointerDown = (event) => {
      const target = event.target;
      if (ioOpen && !target?.closest?.(".mods-io")) setIoOpen(false);
      if (setMenuOpen && !target?.closest?.(".mods-set-menu"))
        setSetMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () =>
      document.removeEventListener("pointerdown", onPointerDown, true);
  }, [ioOpen, setMenuOpen]);

  // The command palette / launch dock hand the page a filter request (mods.md 5).
  // Compare the params object, not its JSON: opening the same mod again must clear the
  // filters and flash the row again.
  const paramsRef = useRef(pageParams);
  const [pendingFocus, setPendingFocus] = useState(null);
  useEffect(() => {
    if (pageParams === paramsRef.current) return;
    paramsRef.current = pageParams;
    const params = pageParams || {};
    if (params.status === "problem")
      updateView({
        status: "problem",
        query: "",
        source: "all",
        category: "",
        memberQuery: "",
      });
    else if (params.category)
      updateView({
        category: params.category,
        query: "",
        source: "all",
        status: "all",
        memberQuery: "",
      });
    else if (params.focusModId || params.modId) {
      updateView({
        query: "",
        source: "all",
        status: "all",
        category: "",
        memberQuery: "",
      });
      setPendingFocus({ id: params.focusModId || params.modId });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageParams]);

  useEffect(() => {
    if (!pendingFocus?.id) return undefined;
    let tries = 0;
    let timer = null;
    const attempt = () => {
      const row = libraryListRef.current?.querySelector?.(
        `li[data-mod-id="${pendingFocus.id}"]`,
      );
      if (!row) {
        if (tries++ < 30) timer = setTimeout(attempt, 50);
        else setPendingFocus(null);
        return;
      }
      row.scrollIntoView?.({ block: "center" });
      flashElement(row);
      const member = memberListRef.current?.querySelector?.(
        `li[data-mod-id="${pendingFocus.id}"]`,
      );
      if (member) flashElement(member);
      setPendingFocus(null);
    };
    timer = setTimeout(attempt, 0);
    return () => clearTimeout(timer);
  }, [pendingFocus]);

  // ------- row behaviours ------------------------------------------------------
  function onRowKeyDown(event, list, mod, setStop, container) {
    if (ROW_MOVE_KEYS.includes(event.key)) {
      event.preventDefault();
      const index = list.findIndex((item) => item.id === mod.id);
      if (index < 0) return;
      let next = index;
      if (event.key === "ArrowDown")
        next = Math.min(list.length - 1, index + 1);
      else if (event.key === "ArrowUp") next = Math.max(0, index - 1);
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = list.length - 1;
      else if (event.key === "PageDown")
        next = Math.min(list.length - 1, index + 8);
      else if (event.key === "PageUp") next = Math.max(0, index - 8);
      const target = list[next];
      if (!target) return;
      setStop(target.id);
      focusRow(container.current, target.id);
      return;
    }
    if (
      event.key === "ContextMenu" ||
      (event.shiftKey && event.key === "F10")
    ) {
      event.preventDefault();
      event.stopPropagation();
      openModMenu(event, mod);
    }
  }

  function openModMenu(event, mod) {
    event.preventDefault();
    const rect = event.currentTarget?.getBoundingClientRect?.();
    setModContext({
      mod,
      x: Number.isFinite(event.clientX)
        ? event.clientX
        : (rect?.left || 0) + 30,
      y: Number.isFinite(event.clientY) ? event.clientY : (rect?.top || 0) + 20,
    });
  }

  function currentDragId(event) {
    if (isBusy || !draggingRef.current) return null;
    return event.dataTransfer.types.includes("application/x-ironclad-member")
      ? draggingRef.current
      : null;
  }
  function dragPayload(event) {
    try {
      return JSON.parse(
        event.dataTransfer.getData("application/x-ironclad-member"),
      );
    } catch {
      return null;
    }
  }
  function onRowDragStart(event, mod) {
    event.dataTransfer.setData(
      "application/x-ironclad-member",
      JSON.stringify({ playset: active?.id, id: mod.id }),
    );
    event.dataTransfer.effectAllowed = "move";
    draggingRef.current = mod.id;
    setDraggingId(mod.id);
    setDropHint(null);
  }
  // The half of the row under the pointer decides the side, and the same value drives
  // the line and the write below it.
  function dropSideFor(event) {
    const rect = event.currentTarget?.getBoundingClientRect?.();
    if (!rect) return true;
    return event.clientY > rect.top + rect.height / 2;
  }
  function onRowDragOver(event, mod) {
    if (!currentDragId(event)) return;
    event.preventDefault();
    event.stopPropagation();
    if (mod.id === draggingRef.current) {
      setDropHint(null);
      return;
    }
    const after = dropSideFor(event);
    setDropHint((previous) =>
      previous?.id === mod.id && previous.after === after
        ? previous
        : { id: mod.id, after },
    );
    keepScrolling(event);
  }
  function onRowDrop(event, mod) {
    event.preventDefault();
    event.stopPropagation();
    const value = dragPayload(event);
    const id = value?.id || draggingRef.current;
    if (!id || isBusy) {
      endDrag();
      return;
    }
    const after = dropSideFor(event);
    endDrag();
    if (value?.playset !== active?.id || id === mod.id) return;
    moveMemberRelative(id, mod.id, after);
  }
  // Dropping on the empty space below the rows appends the member at the end.
  function onListDragOver(event) {
    if (!currentDragId(event)) return;
    event.preventDefault();
    keepScrolling(event);
    if (event.target === event.currentTarget) setDropHint({ end: true });
  }
  function onListDrop(event) {
    event.preventDefault();
    const value = dragPayload(event);
    const id = value?.id || draggingRef.current;
    endDrag();
    if (!id || isBusy || value?.playset !== active?.id) return;
    moveMemberRelative(id, null, true);
  }
  function onListDragLeave(event) {
    if (event.currentTarget.contains(event.relatedTarget)) return;
    stopScrolling();
    if (!draggingRef.current) return;
    setDropHint(null);
  }
  function endDrag() {
    stopScrolling();
    draggingRef.current = null;
    setDraggingId(null);
    setDropHint(null);
  }

  // Dragging inside a 400-member list is useless if the list will not follow the
  // pointer: keep scrolling while the pointer sits near the top or bottom edge.
  function stopScrolling() {
    if (autoScrollRef.current.raf)
      cancelAnimationFrame(autoScrollRef.current.raf);
    autoScrollRef.current = { raf: 0, dir: 0 };
  }
  function keepScrolling(event) {
    const list = memberListRef.current;
    if (!list) return;
    const rect = list.getBoundingClientRect();
    const edge = 56;
    const dir =
      event.clientY < rect.top + edge
        ? -1
        : event.clientY > rect.bottom - edge
          ? 1
          : 0;
    if (autoScrollRef.current.dir === dir) return;
    if (autoScrollRef.current.raf)
      cancelAnimationFrame(autoScrollRef.current.raf);
    autoScrollRef.current = { raf: 0, dir };
    if (!dir) return;
    const tick = () => {
      const target = memberListRef.current;
      if (!target || !autoScrollRef.current.dir) {
        autoScrollRef.current = { raf: 0, dir: 0 };
        return;
      }
      target.scrollTop += autoScrollRef.current.dir * 16;
      const atTop = autoScrollRef.current.dir < 0 && target.scrollTop <= 0;
      const atBottom =
        autoScrollRef.current.dir > 0 &&
        target.scrollTop + target.clientHeight >= target.scrollHeight - 1;
      if (atTop || atBottom) {
        autoScrollRef.current = { raf: 0, dir: 0 };
        return;
      }
      autoScrollRef.current.raf = requestAnimationFrame(tick);
    };
    autoScrollRef.current.raf = requestAnimationFrame(tick);
  }
  useEffect(() => stopScrolling, []);

  // ------- row renderers -------------------------------------------------------
  function sourceLabel(mod) {
    // docs/mod-repository.md 7: where the copy that will load comes from.
    if (mod.origin === "library") return t("下载库");
    if (mod.projectId) return t("模组仓库");
    if (mod.source === "workshop") return "Steam";
    if (mod.source === "pdx") return t("Paradox（旧）");
    return t("本地");
  }

  function categoryFallback(mod, size) {
    const Icon =
      LIBRARY_ICON[CATEGORY_ICONS[mod.category]] || SlidersHorizontal;
    return <Icon size={size} aria-hidden="true" />;
  }

  function emblem(mod, card) {
    return (
      <span className="mods-row__icon" aria-hidden="true">
        <ModThumbnail
          api={api}
          mod={mod}
          className="mod-emblem"
          maxEdge={128}
          fallback={categoryFallback(mod, card ? 22 : 14)}
        />
      </span>
    );
  }

  function libraryTags(mod) {
    return (
      <>
        {!mod.available && (
          <Tag key="missing" tone="bad">
            {t("文件缺失")}
          </Tag>
        )}
        {mod.available && mod.compatibility === "different" && (
          <Tag key="compat" tone="warn">
            {t("版本不匹配")}
          </Tag>
        )}
      </>
    );
  }

  function memberTags(mod) {
    const tags = (depsModel.tags.get(mod.id) || []).filter(
      (tag) => tag.kind !== "reference",
    );
    return tags.map((tag, index) => {
      if (tag.kind === "missing")
        return (
          <Tag key={"missing" + index} tone="bad">
            {t("文件缺失")}
          </Tag>
        );
      if (tag.kind === "order")
        return (
          <Tag key={"order" + index} tone="warn" icon={Link2}>
            {t("应排在 {0} 之后", { 0: tag.label })}
          </Tag>
        );
      if (tag.kind === "conversion")
        return (
          <Tag key={"conversion" + index} tone="warn">
            {t("全面转化冲突")}
          </Tag>
        );
      if (tag.kind === "compatibility")
        return (
          <Tag key={"compat" + index} tone="warn">
            {t("版本不匹配")}
          </Tag>
        );
      if (tag.kind === "added")
        return (
          <Tag key={"added" + index} tone="neutral">
            {t("新增")}
          </Tag>
        );
      return null;
    });
  }

  function rowBody(mod, card, off, tags, inTabOrder) {
    const nameButton = (
      <button
        type="button"
        className={
          "mod-name-button mods-row__label" +
          (off ? " mods-row__label--off" : "")
        }
        title={mod.name}
        translate="no"
        tabIndex={inTabOrder ? 0 : -1}
        onClick={() => setDetailMod(mod)}
      >
        {mod.name}
      </button>
    );
    if (card) {
      return (
        <span className="mods-row__body">
          <span className="mods-row__name">
            {nameButton}
            {tags}
          </span>
          <span className="mods-row__meta" translate="no">
            {sourceLabel(mod)} · {mod.supportedVersion || t("未声明版本")}
          </span>
        </span>
      );
    }
    return (
      <>
        <span className="mods-row__name">
          {nameButton}
          {tags}
        </span>
        <span className="mods-row__meta" translate="no">
          {sourceLabel(mod)} · {mod.supportedVersion || t("未声明版本")}
        </span>
      </>
    );
  }

  function libraryRow(mod) {
    const card = view.density === "card";
    const inSet = modOrderIds.includes(mod.id);
    const stop = libraryStop ?? filtered[0]?.id ?? null;
    const inTabOrder = stop === mod.id;
    return (
      <li
        key={mod.id}
        data-mod-id={mod.id}
        className={
          "mod-row" + (card ? " is-card" : "") + (inSet ? " is-member" : "")
        }
        tabIndex={inTabOrder ? 0 : -1}
        aria-haspopup="menu"
        onFocus={() => setLibraryStop(mod.id)}
        onContextMenu={(event) => openModMenu(event, mod)}
        onKeyDown={(event) =>
          onRowKeyDown(event, filtered, mod, setLibraryStop, libraryListRef)
        }
      >
        {emblem(mod, card)}
        {rowBody(mod, card, false, libraryTags(mod), inTabOrder)}
        {inSet ? (
          <span className="mods-in-set" title={t("已在播放集")}>
            <Check size={16} aria-hidden="true" />
          </span>
        ) : (
          <button
            type="button"
            className="mods-add"
            aria-label={t("加入播放集 {0}", { 0: mod.name })}
            title={t("加入播放集 {0}", { 0: mod.name })}
            disabled={isBusy || !mod.available}
            onClick={() => addMembers([mod.id])}
          >
            <Plus size={16} aria-hidden="true" />
          </button>
        )}
      </li>
    );
  }

  function memberRow(mod, index) {
    const card = view.density === "card";
    const enabled = enabledIds.has(mod.id);
    const stop = memberStop ?? visibleMembers[0]?.id ?? null;
    const inTabOrder = stop === mod.id;
    const position = modOrderIds.indexOf(mod.id);
    const last = modOrderIds.length - 1;
    return (
      <li
        key={mod.id}
        data-mod-id={mod.id}
        className={
          "mods-row mod-row" +
          (card ? " is-card" : "") +
          (enabled ? "" : " is-off") +
          (mod.available ? "" : " is-problem") +
          (draggingId === mod.id ? " is-dragging" : "") +
          (dropHint?.id === mod.id && !dropHint.after
            ? " is-drop-before"
            : "") +
          (dropHint?.id === mod.id && dropHint.after ? " is-drop-after" : "")
        }
        tabIndex={inTabOrder ? 0 : -1}
        aria-haspopup="menu"
        draggable={!isBusy}
        onDragStart={(event) => onRowDragStart(event, mod)}
        onDragEnd={endDrag}
        onDragOver={(event) => onRowDragOver(event, mod)}
        onDrop={(event) => onRowDrop(event, mod)}
        onFocus={() => setMemberStop(mod.id)}
        onContextMenu={(event) => openModMenu(event, mod)}
        onKeyDown={(event) =>
          onRowKeyDown(event, visibleMembers, mod, setMemberStop, memberListRef)
        }
      >
        <span className="mods-row__grip" aria-hidden="true">
          <GripVertical size={14} aria-hidden="true" />
        </span>
        <span className="mods-row__index">
          {String(position + 1).padStart(2, "0")}
        </span>
        {emblem(mod, card)}
        {rowBody(mod, card, !enabled, memberTags(mod), inTabOrder)}
        <button
          type="button"
          className="ui-btn ui-btn--icon-sm mods-move"
          aria-label={t("上移 {0}", { 0: mod.name })}
          title={t("上移 {0}", { 0: mod.name })}
          tabIndex={inTabOrder ? 0 : -1}
          disabled={isBusy || position <= 0}
          onClick={() => moveMemberBy(mod.id, -1)}
        >
          <ArrowUp size={14} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="ui-btn ui-btn--icon-sm mods-move"
          aria-label={t("下移 {0}", { 0: mod.name })}
          title={t("下移 {0}", { 0: mod.name })}
          tabIndex={inTabOrder ? 0 : -1}
          disabled={isBusy || position < 0 || position >= last}
          onClick={() => moveMemberBy(mod.id, 1)}
        >
          <ArrowDown size={14} aria-hidden="true" />
        </button>
        <button
          type="button"
          role="switch"
          className="ui-switch mods-toggle"
          aria-checked={enabled}
          aria-label={t(enabled ? "停用 {0}" : "启用 {0}", { 0: mod.name })}
          tabIndex={inTabOrder ? 0 : -1}
          disabled={isBusy || (!mod.available && !enabled)}
          onClick={() => toggleMod(mod.id)}
        />
        <button
          type="button"
          className="ui-btn ui-btn--icon-sm mods-remove"
          aria-label={t("从播放集移除 {0}", { 0: mod.name })}
          title={t("从播放集移除 {0}", { 0: mod.name })}
          tabIndex={inTabOrder ? 0 : -1}
          disabled={isBusy}
          onClick={() => removeMember(mod.id)}
        >
          <X size={14} aria-hidden="true" />
        </button>
      </li>
    );
  }

  // ------- bulk operations -----------------------------------------------------
  const addableIds = filtered
    .filter((mod) => mod.available && !modOrderIds.includes(mod.id))
    .map((mod) => mod.id);
  const bulkAdd = bulkAddState(addableIds.length);
  const bulkAddLabel = bulkAdd.showCount
    ? t("加入 {0} 个模组", { 0: bulkAdd.count })
    : t("加入筛选结果");
  const enableIds = visibleMembers
    .filter((mod) => mod.available && !enabledIds.has(mod.id))
    .map((mod) => mod.id);
  const bulkEnable = bulkAddState(enableIds.length);
  const bulkEnableLabel = bulkEnable.showCount
    ? t("启用 {0} 个模组", { 0: bulkEnable.count })
    : t("启用筛选结果");
  const enabledCount = memberList.filter((mod) =>
    enabledIds.has(mod.id),
  ).length;

  function disableAll() {
    updateMods([], t("已停用全部 {0} 个模组", { 0: enabledCount }));
  }
  function enableFiltered() {
    const next = [...new Set([...(active?.modIds || []), ...enableIds])];
    updateMods(next);
  }
  function clearFilters() {
    updateView({
      query: "",
      source: "all",
      status: "all",
      category: "",
      memberQuery: "",
    });
  }
  function fixOrderProblem(problem) {
    const target = modOrderIds.indexOf(problem.fixTargetId);
    if (target < 0) return;
    moveMemberTo(
      problem.memberId,
      target,
      t("已把 {0} 移到 {1} 之后", {
        0: problem.memberName,
        1: problem.fixTargetName,
      }),
    );
  }
  function applySuggestion() {
    if (!suggestion) return;
    applyMemberOrder(
      suggestion.order,
      t("已按建议顺序调整 {0} 个模组的位置", { 0: suggestion.moved }),
    );
    setSuggestOpen(false);
  }

  function setMenuSelect(id) {
    if (id === "create" || id === "copy" || id === "rename") openModal(id);
    else if (id === "delete") setModal("delete");
    else if (id === "deps") setDepsOpen(true);
  }

  // ------- empty states --------------------------------------------------------
  const emptyCauseKinds = (
    empty.causes.length ? empty.causes : empty.active
  ).map((kind) =>
    kind === "query" ? "名称搜索" : kind === "source" ? "模组来源" : "模组状态",
  );
  const emptyReason = emptyCauseKinds.length
    ? t("当前筛选没有匹配项：{0}", {
        0: emptyCauseKinds.map((key) => t(key)).join("、"),
      })
    : "";

  const densityButtons = (
    <div className="mods-density" role="group" aria-label={t("显示密度")}>
      <button
        type="button"
        className="mods-density__item"
        aria-label={t("紧凑列表")}
        aria-pressed={view.density === "compact"}
        onClick={() => updateView({ density: "compact" })}
      >
        <List size={14} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="mods-density__item"
        aria-label={t("卡片列表")}
        aria-pressed={view.density === "card"}
        onClick={() => updateView({ density: "card" })}
      >
        <LayoutList size={14} aria-hidden="true" />
      </button>
    </div>
  );

  const searchBox = (value, onChange, label, placeholder) => (
    <label className="mods-search">
      <Search size={14} aria-hidden="true" />
      <input
        type="text"
        className="mods-search__input"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {value ? (
        <button
          type="button"
          className="ui-btn ui-btn--icon-sm mods-search__clear"
          aria-label={t("清除搜索")}
          onClick={() => onChange("")}
        >
          <X size={14} aria-hidden="true" />
        </button>
      ) : null}
    </label>
  );

  const libraryEmpty = modsList.length === 0;

  return (
    <div className="mods">
      <div className={"mods-grid" + (depsOpen ? " is-deps" : "")}>
        {!depsOpen && (
          <section
            className="playset-library"
            role="region"
            aria-label={t("模组库")}
          >
            <div className="mods-panel__head">
              <div className="mods-panel__title-row">
                <h2 className="mods-panel__title" translate="no">
                  {t("模组库")}
                </h2>
                <Pill tone="dim">
                  <span className="mods-count">{modsList.length}</span>
                </Pill>
                {densityButtons}
              </div>
              {searchBox(
                view.query,
                (query) => updateView({ query }),
                t("搜索模组库"),
                t("搜索名称或标签"),
              )}
              <div className="mods-filters">
                <Segmented
                  label={t("模组来源")}
                  value={view.source}
                  onChange={(source) => updateView({ source })}
                  options={[
                    { id: "all", label: t("全部") },
                    { id: "workshop", label: t("Steam 工坊") },
                    { id: "local", label: t("本地") },
                  ]}
                />
                <Select
                  label={t("模组状态")}
                  value={view.status}
                  onChange={(status) => updateView({ status })}
                  options={[
                    { value: "all", label: t("所有状态") },
                    { value: "in", label: t("已在播放集") },
                    { value: "out", label: t("未加入") },
                    { value: "problem", label: t("有问题") },
                  ]}
                />
                <Select
                  label={t("排序")}
                  value={view.sort}
                  onChange={(sort) => updateView({ sort })}
                  options={[
                    { value: "name-asc", label: t("名称 A → Z") },
                    { value: "updated", label: t("最近更新") },
                  ]}
                />
              </div>
              <div className="mods-panel__summary playset-list-summary">
                <div className="mods-summary-filters">
                  <span>
                    {t("显示 {0} / {1} 项", {
                      0: filtered.length,
                      1: modsList.length,
                    })}
                  </span>
                  {view.category ? (
                    <button
                      type="button"
                      className="mods-filter-tag"
                      onClick={() => updateView({ category: "" })}
                      aria-label={t("移除类别筛选")}
                    >
                      {t("类别：{0}", {
                        0: t(CATEGORY_LABELS[view.category] || view.category),
                      })}
                      <X aria-hidden="true" size={12} />
                    </button>
                  ) : null}
                </div>
                <button
                  type="button"
                  className="ui-btn ui-btn--link mods-add-filtered"
                  disabled={isBusy || addableIds.length === 0}
                  onClick={() => addMembers(addableIds)}
                >
                  {bulkAddLabel}
                </button>
              </div>
            </div>
            <ul
              className="mods-list"
              role="list"
              aria-label={t("模组库列表")}
              ref={libraryListRef}
            >
              {libraryEmpty ? (
                <li className="mods-empty empty-state">
                  <p className="mods-empty__title">{t("模组库还没有模组。")}</p>
                  <p>
                    {t(
                      "在 Steam 订阅模组或添加本地 .mod 文件后，点击刷新资料。",
                    )}
                  </p>
                  <Button
                    variant="link"
                    icon={ArrowRight}
                    onClick={() => openPage("discover")}
                  >
                    {t("发现模组")}
                  </Button>
                </li>
              ) : filtered.length === 0 ? (
                <li className="mods-empty empty-state">
                  <p className="mods-empty__title">{t("没有找到匹配的模组")}</p>
                  <p>
                    {t("没有符合筛选条件的模组。")}
                    {emptyReason ? " " + emptyReason : ""}
                  </p>
                  {empty.canReset && (
                    <Button variant="secondary" onClick={clearFilters}>
                      {t("清除筛选")}
                    </Button>
                  )}
                </li>
              ) : (
                filtered.map((mod) => libraryRow(mod))
              )}
            </ul>
          </section>
        )}

        <section
          className="playset-members"
          role="region"
          aria-label={t("当前播放集")}
        >
          <div className="mods-panel__head">
            <div className="mods-panel__title-row">
              <h2
                className="mods-panel__title mods-panel__title--ellipsis"
                title={playsetName}
                translate="no"
              >
                {playsetName}
              </h2>
              <span className="mods-enabled-count">
                {t("{0} / {1} 已启用", {
                  0: enabledCount,
                  1: modOrderIds.length,
                })}
              </span>
              {problemCount > 0 && (
                <button
                  type="button"
                  className="ui-pill ui-pill--warn playset-problems"
                  onClick={() => setDepsOpen(true)}
                >
                  <TriangleAlert size={13} aria-hidden="true" />
                  {t("{0} 个问题", { 0: problemCount })}
                </button>
              )}
              <div className="mods-set-menu">
                <button
                  type="button"
                  className="ui-btn ui-btn--icon"
                  aria-label={t("播放集操作")}
                  title={t("播放集操作")}
                  aria-haspopup="menu"
                  aria-expanded={setMenuOpen}
                  onClick={() => setSetMenuOpen((value) => !value)}
                >
                  <MoreHorizontal size={16} aria-hidden="true" />
                </button>
                <Menu
                  open={setMenuOpen}
                  onClose={() => setSetMenuOpen(false)}
                  onSelect={setMenuSelect}
                  label={t("播放集操作")}
                  className="mods-set-menu__menu"
                  items={[
                    { id: "create", label: t("新建播放集") },
                    { id: "copy", label: t("复制播放集") },
                    { id: "rename", label: t("重命名播放集") },
                    { divider: true, id: "set-divider-1" },
                    { id: "deps", label: t("依赖与顺序") },
                    { divider: true, id: "set-divider-2" },
                    {
                      id: "delete",
                      label: t("删除播放集"),
                      danger: true,
                      disabled: playsets.length <= 1,
                    },
                  ]}
                />
              </div>
            </div>
            {searchBox(
              view.memberQuery,
              (memberQuery) => updateView({ memberQuery }),
              t("搜索当前播放集"),
              t("搜索当前播放集"),
            )}
            <div className="mods-panel__summary">
              <span className="mods-order-hint">
                {t("加载顺序：拖动把手，或用 ↑ ↓ 调整")}
              </span>
              <span className="mods-summary-actions">
                <button
                  type="button"
                  className="ui-btn ui-btn--link"
                  disabled={isBusy || enableIds.length === 0}
                  onClick={enableFiltered}
                >
                  {bulkEnableLabel}
                </button>
                <button
                  type="button"
                  className="ui-btn ui-btn--link mods-disable-all"
                  disabled={isBusy || enabledCount === 0}
                  onClick={disableAll}
                >
                  {t("全部停用（{0}）", { 0: enabledCount })}
                </button>
              </span>
            </div>
          </div>
          <ol
            className={"mods-list" + (dropHint?.end ? " is-drop-end" : "")}
            role="list"
            aria-label={t("当前播放集模组")}
            ref={memberListRef}
            onDragOver={onListDragOver}
            onDragLeave={onListDragLeave}
            onDrop={onListDrop}
          >
            {visibleMembers.length === 0 ? (
              <li className="mods-empty empty-state">
                <p className="mods-empty__title">
                  {view.memberQuery
                    ? t("没有找到匹配的模组")
                    : t("这个播放集还没有模组。")}
                </p>
              </li>
            ) : (
              visibleMembers.map((mod) => memberRow(mod))
            )}
          </ol>
        </section>

        {depsOpen && (
          <aside className="mods-deps" aria-label={t("依赖与顺序")}>
            <div className="mods-deps__head">
              <h2 className="mods-deps__title">{t("依赖与顺序")}</h2>
              <Pill tone={problemCount > 0 ? "warn" : "ok"}>
                {problemCount > 0
                  ? t("{0} 个问题", { 0: problemCount })
                  : t("没有问题")}
              </Pill>
              <button
                type="button"
                className="ui-btn ui-btn--icon"
                aria-label={t("返回模组库")}
                title={t("返回模组库")}
                onClick={() => setDepsOpen(false)}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <ul className="mods-deps__cards">
              {depsModel.problems.order.map((problem) => (
                <li
                  className="mods-deps-card mods-deps-card--warn"
                  key={`${problem.memberId}:${problem.referenceId}`}
                >
                  <div className="mods-deps-card__head">
                    <span className="mods-deps-card__icon">
                      <TriangleAlert size={15} aria-hidden="true" />
                    </span>
                    <div className="mods-deps-card__text">
                      <span className="mods-deps-card__title">
                        {t("{0} 排在了 {1} 前面", {
                          0: problem.memberName,
                          1: problem.referenceName,
                        })}
                      </span>
                      <span className="mods-deps-card__body">
                        {t("要排在 {0} 之后才会按作者声明的顺序加载。", {
                          0: problem.referenceName,
                        })}
                      </span>
                    </div>
                  </div>
                  <div className="mods-deps-card__actions">
                    <Button
                      variant="secondary"
                      className="ui-btn--sm"
                      disabled={isBusy}
                      onClick={() => fixOrderProblem(problem)}
                    >
                      {t("移到 {0} 之后", { 0: problem.fixTargetName })}
                    </Button>
                  </div>
                </li>
              ))}
              {depsModel.problems.conversion &&
              depsModel.problems.conversion.length > 1 ? (
                <li className="mods-deps-card mods-deps-card--warn">
                  <div className="mods-deps-card__head">
                    <span className="mods-deps-card__icon">
                      <TriangleAlert size={15} aria-hidden="true" />
                    </span>
                    <div className="mods-deps-card__text">
                      <span className="mods-deps-card__title">
                        {t("{0} 和 {1} 同时启用", {
                          0: depsModel.problems.conversion[0].name,
                          1: depsModel.problems.conversion[1].name,
                        })}
                      </span>
                      <span className="mods-deps-card__body">
                        {t("两个都标为全面转化，通常不能同时使用。")}
                      </span>
                    </div>
                  </div>
                  <div className="mods-deps-card__actions">
                    {depsModel.problems.conversion.map((mod) => (
                      <Button
                        key={mod.id}
                        variant="secondary"
                        className="ui-btn--sm"
                        disabled={isBusy}
                        onClick={() =>
                          updateMods(
                            (active?.modIds || []).filter(
                              (id) => id !== mod.id,
                            ),
                          )
                        }
                      >
                        {t("停用 {0}", { 0: mod.name })}
                      </Button>
                    ))}
                  </div>
                </li>
              ) : null}
              {depsModel.notes.map((note) =>
                note.kind === "many" ? (
                  <li className="mods-deps-card" key={`${note.memberId}:many`}>
                    <div className="mods-deps-card__head">
                      <span className="mods-deps-card__icon">
                        <TriangleAlert size={15} aria-hidden="true" />
                      </span>
                      <div className="mods-deps-card__text">
                        <span className="mods-deps-card__title">
                          {t(
                            "{0} 声明了 {1} 个加载顺序参考，其中 {2} 个不在播放集里",
                            {
                              0: note.memberName,
                              1: note.count,
                              2: Math.max(0, note.count - note.insideCount),
                            },
                          )}
                        </span>
                      </div>
                    </div>
                  </li>
                ) : (
                  <li
                    className="mods-deps-card"
                    key={`${note.memberId}:${note.referenceId}`}
                  >
                    <div className="mods-deps-card__head">
                      <span className="mods-deps-card__icon">
                        <TriangleAlert size={15} aria-hidden="true" />
                      </span>
                      <div className="mods-deps-card__text">
                        <span className="mods-deps-card__title">
                          {note.kind === "disabled"
                            ? t("{0} 声明的加载顺序参考 {1} 已停用", {
                                0: note.memberName,
                                1: note.referenceName,
                              })
                            : t("{0} 声明的加载顺序参考 {1} 不在播放集里", {
                                0: note.memberName,
                                1: note.referenceName,
                              })}
                        </span>
                        <span className="mods-deps-card__body">
                          {t(
                            "作者声明的参考不一定是必需前置，可能只是兼容说明；游戏里缺内容时再加入它。",
                          )}
                        </span>
                      </div>
                    </div>
                    <div className="mods-deps-card__actions">
                      {note.kind === "disabled" ? (
                        <Button
                          variant="secondary"
                          className="ui-btn--sm"
                          disabled={isBusy}
                          onClick={() =>
                            updateMods([
                              ...new Set([
                                ...(active?.modIds || []),
                                note.referenceId,
                              ]),
                            ])
                          }
                        >
                          {t("启用 {0}", { 0: note.referenceName })}
                        </Button>
                      ) : (
                        <Button
                          variant="secondary"
                          className="ui-btn--sm"
                          disabled={isBusy}
                          onClick={() => addMembers([note.referenceId])}
                        >
                          {t("加入 {0}", { 0: note.referenceName })}
                        </Button>
                      )}
                    </div>
                  </li>
                ),
              )}
            </ul>
            {problemCount === 0 && (
              <Callout tone="ok" icon={Check}>
                {t("加载顺序没有问题。")}
              </Callout>
            )}
            <div className="mods-deps__section">
              <h3>{t("建议顺序")}</h3>
              <p>
                {t(
                  "按加载顺序参考和模组类别算出加载顺序。先看前后对比，确认后才会改动。",
                )}
              </p>
              <div>
                <Button
                  variant="secondary"
                  icon={ListFilter}
                  onClick={() => setSuggestOpen(true)}
                >
                  {t("查看建议顺序")}
                </Button>
              </div>
            </div>
            {versionNotes.length > 0 && (
              <div className="mods-deps__section">
                <h3>{t("游戏版本")}</h3>
                {versionNotes.map((mod) => (
                  <p key={mod.id}>
                    {t(
                      "{0} 声明支持 {1}，游戏是 {2}。通常还能用，出问题时先停用它。",
                      {
                        0: mod.name,
                        1: mod.supportedVersion || t("未声明版本"),
                        2: gameVersion || t("未识别"),
                      },
                    )}
                  </p>
                ))}
              </div>
            )}
          </aside>
        )}
      </div>

      <ImportExportDialogs
        mode={ioMode}
        onClose={() => setIoMode(null)}
        active={active}
        bridge={api}
        perform={perform}
        onState={setState}
        Dialog={Dialog}
      />
      {adoptOpen ? (
        <AdoptDialog
          api={api}
          mods={modsList}
          modOrder={modOrderIds}
          busy={isBusy}
          perform={perform}
          onState={setState}
          onClose={() => setAdoptOpen(false)}
        />
      ) : null}

      <div className="mods-order-drawer">
        <Drawer
          modal
          open={suggestOpen}
          onClose={() => setSuggestOpen(false)}
          title={t("建议顺序")}
          subtitle={playsetName}
          label={t("建议顺序")}
          foot={
            <>
              <Button variant="secondary" onClick={() => setSuggestOpen(false)}>
                {t("取消")}
              </Button>
              <Button
                variant="gold-outline"
                disabled={!suggestion || suggestion.moved === 0}
                onClick={applySuggestion}
              >
                {t("应用建议顺序")}
              </Button>
            </>
          }
        >
          <div className="mods-order__settings">
            <div
              className="mods-order__modes"
              role="radiogroup"
              aria-label={t("整理方式")}
            >
              <button
                type="button"
                role="radio"
                className="mods-order__mode"
                aria-checked={suggestMode === "fix"}
                onClick={() => setSuggestMode("fix")}
              >
                {t("只修正顺序")}
              </button>
              <button
                type="button"
                role="radio"
                className="mods-order__mode"
                aria-checked={suggestMode === "sort"}
                onClick={() => setSuggestMode("sort")}
              >
                {t("按类别整理")}
              </button>
            </div>
            <p className="mods-order__hint">
              {suggestMode === "sort"
                ? t(
                    "按 全面转化 → 机制与工具 → 汉化 → 美术与音乐 → 界面 排列；同类之间保持原来的先后，参考的模组始终排在前面。",
                  )
                : t("只移动排在参考模组前面的模组，其余保持你自己排的顺序。")}
            </p>
            <p
              className={
                "mods-order__summary" +
                (suggestion && suggestion.moved === 0
                  ? " mods-order__summary--ok"
                  : "")
              }
            >
              {suggestion && suggestion.moved > 0
                ? t("{0} 个模组的位置会变化。应用后右下角可以撤销。", {
                    0: suggestion.moved,
                  })
                : t("现在的顺序已经符合建议。")}
            </p>
          </div>
          <div className="mods-order__columns">
            <span>{t("位次")}</span>
            <span>{t("建议顺序")}</span>
            <span>{t("和现在相比")}</span>
          </div>
          <ol className="mods-order__list" aria-label={t("建议的加载顺序")}>
            {(suggestion?.order || []).map((id, index) => {
              const mod = memberList.find((item) => item.id === id);
              const was = modOrderIds.indexOf(id);
              const delta = was < 0 ? 0 : was - index;
              return (
                <li
                  key={id}
                  className={
                    "deps-drawer__row" + (delta !== 0 ? " is-moved" : "")
                  }
                >
                  <span className="deps-drawer__pos">{index + 1}</span>
                  <span
                    className={
                      "deps-drawer__name" +
                      (enabledIds.has(id) ? "" : " deps-drawer__name--off")
                    }
                    translate="no"
                    title={mod?.name || id}
                  >
                    {mod?.name || id}
                  </span>
                  <span className="deps-drawer__delta">
                    {delta === 0 ? (
                      <strong>—</strong>
                    ) : (
                      <strong>
                        {delta > 0 ? `↑ ${delta}` : `↓ ${-delta}`}
                      </strong>
                    )}
                    <span>{t("原第 {0} 位", { 0: was + 1 })}</span>
                  </span>
                </li>
              );
            })}
          </ol>
        </Drawer>
      </div>
    </div>
  );
}
