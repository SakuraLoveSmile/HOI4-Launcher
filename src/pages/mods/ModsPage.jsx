import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpDown,
  ChevronDown,
  FlaskConical,
  Package,
  Search,
} from "lucide-react";
import Dialog from "../../ui/Dialog.jsx";
import Menu from "../../ui/Menu.jsx";
import ModCoverage from "../../ModCoverage.jsx";
import PlaysetSnapshots from "../../PlaysetSnapshots.jsx";
import { useI18n } from "../../i18n.jsx";
import { useRememberedView } from "../../view-state.js";
import { explainEmpty } from "../../library-empty.mjs";
import { deleteOutcome } from "../../playset-delete.mjs";
import { api } from "../../app/env.js";
import { openPage } from "../../app/navigation.js";
import ModLibraryPanel from "./ModLibraryPanel.jsx";
import DepsPanel from "./DepsPanel.jsx";
import SuggestOrderDrawer from "./SuggestOrderDrawer.jsx";
import { analyzeDeps } from "../../features/deps/deps.mjs";
import { pushLayer } from "../../app/shortcuts.js";
import "./deps.css";
import PlaysetPanel from "./PlaysetPanel.jsx";
import "./mods.css";

// 模组管理 (docs/ui-refactor/pages/mods.md). Two panels side by side: the library and the
// current playset. Import/export, snapshots and the coverage check live in the title row.
export default function ModsPage({ app }) {
  const { t, locale } = useI18n();
  const {
    active,
    addMembers,
    applyMemberOrder,
    coverageReport,
    isBusy,
    launchPending,
    members,
    mods,
    moveMemberBy,
    moveMemberTo,
    openModal,
    perform,
    removeMember,
    setCoverageReport,
    setDetailMod,
    setModContext,
    setModal,
    setPageActions,
    setState,
    settings,
    state,
    toggleMod,
    updateMods,
  } = app;
  // mods-safety 4.2: the dependency view replaces the library column with its own
  // panel; it is a view state, not a modal, so the playset stays where it is.
  const [depsView, setDepsView] = useState(false);
  // Esc leaves the dependency view, like every other layer (shell.md 6).
  useEffect(() => {
    if (!depsView) return undefined;
    return pushLayer(() => setDepsView(false));
  }, [depsView]);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [view, setView] = useRememberedView("mods", {
    query: "",
    memberQuery: "",
    source: "all",
    status: "all",
    sort: "name-asc",
    density: "list",
    category: "",
  });
  const [io, setIo] = useState(false);
  const [menu, setMenu] = useState(false);
  const [transfer, setTransfer] = useState(null);
  const [official, setOfficial] = useState(null);
  const [selection, setSelection] = useState([]);
  const [json, setJson] = useState("");
  const [transferError, setTransferError] = useState("");
  const [confirmAdd, setConfirmAdd] = useState(false);
  const jsonRef = useRef(null);

  const order = active?.modOrder || active?.modIds || [];
  const positions = new Map(order.map((id, index) => [id, index]));
  const enabled = new Set(active?.modIds || []);
  const category = view.category || "";
  const matches = (mod, text) => {
    const value = String(text || "")
      .trim()
      .toLocaleLowerCase(locale);
    if (!value) return true;
    return [mod.name, mod.originalName, mod.remoteId, ...(mod.tags || [])]
      .filter(Boolean)
      .join(" ")
      .toLocaleLowerCase(locale)
      .includes(value);
  };
  const inStatus = (mod, value) =>
    value === "all" ||
    (value === "in" && positions.has(mod.id)) ||
    (value === "out" && !positions.has(mod.id)) ||
    (value === "problem" &&
      (!mod.available || mod.compatibility === "different"));
  const inSource = (mod, value) =>
    value === "all" ||
    (value === "local" ? mod.source === "local" : mod.source === "workshop");
  const visible = mods
    .filter(
      (mod) =>
        inSource(mod, view.source) &&
        matches(mod, view.query) &&
        inStatus(mod, view.status) &&
        (!category || (mod.tags || []).includes(category)),
    )
    .sort((a, b) =>
      view.sort === "updated"
        ? String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")) ||
          a.name.localeCompare(b.name, locale)
        : a.name.localeCompare(b.name, locale),
    )
    .map((mod) => ({ ...mod, inSet: positions.has(mod.id) }));
  const additions = visible.filter(
    (mod) => mod.available && !positions.has(mod.id),
  );
  const empty = explainEmpty({
    query: view.query,
    source: view.source,
    status: view.status,
    countWith: (patch) =>
      mods.filter(
        (mod) =>
          inSource(mod, patch.source ?? view.source) &&
          matches(mod, patch.query ?? view.query) &&
          inStatus(mod, patch.status ?? view.status),
      ).length,
  });
  const enabledCount = members.filter((mod) => enabled.has(mod.id)).length;

  // Dependency view (contract 6.4/6.5). The declaration table is only ever a load
  // order hint, so this reports order problems and neutral notes, never "missing".
  const depsMembers = useMemo(
    () => members.map((mod) => ({ ...mod, enabled: enabled.has(mod.id) })),
    [members, enabled],
  );
  const addedNames = (app.launchChanges?.items || [])
    .filter((item) => item.kind === "added")
    .map((item) => item.name);
  const deps = useMemo(
    () => analyzeDeps({ members: depsMembers, library: mods, addedIds: addedNames }),
    [depsMembers, mods, addedNames],
  );
  const references = useMemo(() => {
    const byName = new Map(
      mods.map((mod) => [
        String(mod.originalName || mod.name).trim().toLowerCase(),
        mod.id,
      ]),
    );
    const map = new Map();
    for (const mod of depsMembers) {
      const ids = [];
      for (const reference of mod.dependencies || []) {
        const target = byName.get(String(reference).trim().toLowerCase());
        if (target) ids.push(target);
      }
      map.set(mod.id, ids);
    }
    return map;
  }, [depsMembers, mods]);
  const versionMismatch = depsMembers.filter(
    (mod) => mod.compatibility === "different",
  );

  async function runTransfer(task, success) {
    setTransferError("");
    return perform(
      "transfer",
      async () => {
        try {
          return await task();
        } catch (error) {
          setTransferError(
            (error?.message || String(error)).replace(
              /^Error invoking remote method '[^']+': (Error: )?/,
              "",
            ),
          );
          // Give the keyboard a place to continue: the field that needs fixing.
          setTimeout(() => jsonRef.current?.focus(), 0);
          return null;
        }
      },
      success,
    );
  }

  async function openOfficial() {
    await perform("official", async () => {
      const result = await api.getOfficialPlaysets();
      setOfficial(result);
      setSelection(
        result.playsets
          .filter((item) => item.isActive)
          .map((item) => item.sourceId),
      );
      setTransfer("official");
      return result;
    });
  }

  async function importText() {
    // The backend picks the next free name when the document's name is taken, so the
    // toast is derived from the resulting state instead of a fixed sentence.
    let requested = "";
    try {
      const parsed = JSON.parse(json);
      if (typeof parsed?.name === "string") requested = parsed.name;
    } catch {
      requested = "";
    }
    return runTransfer(
      async () => {
        const imported = await api.importPlayset(json);
        setState(imported);
        setTransfer(null);
        return imported;
      },
      (result) => {
        const name = result?.settings?.playsets?.find(
          (item) => item.id === result.settings.activePlaysetId,
        )?.name;
        if (!name) return "播放集已导入";
        return requested.trim() && requested.trim() !== name
          ? t("已导入为「{0}」，因为已有同名播放集。", { 0: name })
          : t("播放集已导入为「{0}」", { 0: name });
      },
    );
  }

  function addAll() {
    if (additions.length > 10) {
      setConfirmAdd(true);
      return;
    }
    addMembers(additions.map((mod) => mod.id));
  }

  // The title row lives in the shell; the page contributes its actions (mods.md 2.1).
  useEffect(() => {
    setPageActions(
      <>
        <div className="mods-head__anchor">
          <button
            type="button"
            className="ui-btn ui-btn--sm"
            aria-haspopup="menu"
            aria-expanded={io}
            disabled={isBusy}
            onClick={() => setIo(!io)}
          >
            <ArrowUpDown aria-hidden="true" size={14} />
            {t("导入 / 导出")}
            <ChevronDown aria-hidden="true" size={12} />
          </button>
          <Menu
            open={io}
            items={ioItems}
            label={t("导入 / 导出")}
            className="mods-menu"
            onSelect={onIoSelect}
            onClose={() => setIo(false)}
          />
        </div>
        <PlaysetSnapshots
          api={api}
          state={state}
          active={active}
          busy={isBusy || launchPending}
          perform={perform}
          onState={setState}
          Dialog={Dialog}
        />
        <ModCoverage
          api={api}
          state={state}
          active={active}
          busy={isBusy || launchPending}
          perform={perform}
          Dialog={Dialog}
          report={coverageReport}
          setReport={setCoverageReport}
        />
      </>,
    );
    return () => setPageActions(null);
  }, [io, isBusy, locale, active?.id, setPageActions]);

  const ioItems = [
    { id: "official", label: t("导入官方播放集") },
    { id: "json", label: t("从 JSON 导入") },
    { id: "sep", divider: true },
    { id: "export", label: t("导出当前播放集（JSON）") },
  ];
  const playsetItems = [
    { id: "create", label: t("新建播放集") },
    { id: "copy", label: t("复制播放集") },
    { id: "rename", label: t("重命名播放集") },
    { id: "deps", label: t("依赖与顺序") },
    { id: "sep", divider: true },
    {
      id: "delete",
      label: t("删除播放集"),
      danger: true,
      // playset-delete.mjs keeps the rule: the last playset cannot be deleted.
      disabled: !deleteOutcome({
        playsets: settings.playsets,
        activeId: active?.id,
      }).canDelete,
    },
  ];

  async function onIoSelect(id) {
    if (id === "official") return openOfficial();
    if (id === "json") {
      setJson("");
      setTransferError("");
      setTransfer("import");
      return undefined;
    }
    return perform("export", async () => {
      const result = await api.exportPlayset(active.id);
      setJson(JSON.stringify(result.document, null, 2));
      setTransfer("export");
      return result;
    });
  }

  function onPlaysetSelect(id) {
    if (id === "deps") return setDepsView(true);
    if (id === "delete") return setModal("delete");
    return openModal(id);
  }

  return (
    <div className="mods">
      {confirmAdd ? (
        <div className="playset-confirm">
          <span>
            {t("将把 {0} 个模组加入当前播放集。", { 0: additions.length })}
          </span>
          <button
            type="button"
            className="ui-btn ui-btn--sm"
            onClick={() => {
              setConfirmAdd(false);
              addMembers(additions.map((mod) => mod.id));
            }}
          >
            {t("加入筛选结果")}
          </button>
          <button
            type="button"
            className="ui-btn ui-btn--sm"
            onClick={() => setConfirmAdd(false)}
          >
            {t("取消")}
          </button>
        </div>
      ) : null}
      <div className={"mods-grid" + (depsView ? " mods-grid--deps" : "")}>
          {active?.modIds?.length && (
            <div className="mods-triage-entry">
              <button
                type="button"
                className="ui-btn ui-btn--sm"
                onClick={() => openPage("triage")}
              >
                <FlaskConical aria-hidden="true" size={14} />
                {t("找出导致崩溃的模组")}
              </button>
            </div>
        )}

        {depsView ? (
          <DepsPanel
            deps={deps}
            members={depsMembers}
            versionMismatch={versionMismatch}
            onClose={() => setDepsView(false)}
            onMoveAfter={(id, targetId) => {
              const index = members.findIndex((mod) => mod.id === targetId);
              if (index < 0) return;
              const moved = members.find((mod) => mod.id === id)?.name || id;
              const target =
                members.find((mod) => mod.id === targetId)?.name || targetId;
              moveMemberTo(
                id,
                index,
                t("已把 {0} 移到 {1} 之后", { 0: moved, 1: target }),
              );
            }}
            onAdd={(referenceId) => addMembers([referenceId])}
            onEnable={(id) => toggleMod(id)}
            onDisable={(id) => toggleMod(id)}
            onSuggest={() => setSuggestOpen(true)}
          />
        ) : null}
        <ModLibraryPanel
          hidden={depsView}
          density={view.density}
          onDensity={(density) => setView({ density })}
          query={view.query}
          onQuery={(query) => setView({ query })}
          source={view.source}
          onSource={(source) => setView({ source })}
          status={view.status}
          onStatus={(status) => setView({ status })}
          sort={view.sort}
          onSort={(sort) => setView({ sort })}
          visible={visible}
          total={mods.length}
          additions={additions}
          onAdd={(mod) => addMembers([mod.id])}
          onAddAll={addAll}
          onDetail={setDetailMod}
          onDiscover={() => app.openPage("discover")}
          onContextMenu={(event, mod) => {
            event.preventDefault();
            setModContext({ mod, x: event.clientX, y: event.clientY });
          }}
          empty={empty}
          category={category}
          onClearCategory={() => setView({ category: "" })}
        />
        <PlaysetPanel
          active={active}
          members={members}
          enabled={enabled}
          enabledCount={enabledCount}
          query={view.memberQuery}
          onQuery={(memberQuery) => setView({ memberQuery })}
          onToggle={toggleMod}
          onRemove={removeMember}
          onMove={(id, delta) => moveMemberBy(id, delta)}
          onMoveTo={(id, index) => moveMemberTo(id, index)}
          onAllOff={() =>
            updateMods(
              [],
              t("已停用全部 {0} 个模组", { 0: active?.modIds?.length || 0 }),
            )
          }
          onEnableAll={(ids) =>
            updateMods([
              ...(active?.modIds || []),
              ...ids.filter((id) => !enabled.has(id)),
            ])
          }
          busy={isBusy}
          density={view.density}
          menu={menu}
          onMenu={setMenu}
          playsetItems={playsetItems}
          problemCount={deps.problems.count}
          tags={deps.tags}
          onOpenDeps={() => setDepsView(true)}
          onPlaysetSelect={onPlaysetSelect}
          onCloseMenu={() => setMenu(false)}
          onDetail={setDetailMod}
          onContextMenu={(event, mod) => {
            event.preventDefault();
            setModContext({ mod, x: event.clientX, y: event.clientY });
          }}
        />
      </div>





      {suggestOpen ? (
        <SuggestOrderDrawer
          members={depsMembers}
          references={references}
          busy={isBusy}
          onClose={() => setSuggestOpen(false)}
          onApply={(order) => {
            setSuggestOpen(false);
            const ids = order.filter((id) => enabled.has(id));
            applyMemberOrder(
              order,
              t("已按建议顺序调整 {0} 个模组的位置", { 0: ids.length }),
            );
          }}
        />
      ) : null}

      {transfer === "official" ? (
      <Dialog
        title={t("导入官方播放集")}
        onClose={() => setTransfer(null)}
        footer={
          <>
            <button
              type="button"
              className="ui-btn"
              onClick={() => setTransfer(null)}
            >
              {t("取消")}
            </button>
            <button
              type="button"
              className="ui-btn ui-btn--gold-outline"
              disabled={!selection.length}
              onClick={() =>
                perform(
                  "import",
                  async () => {
                    const imported = await api.importOfficialPlaysets(selection);
                    setState(imported.state);
                    setTransfer(null);
                    return imported;
                  },
                  "官方播放集已导入",
                )
              }
            >
              {t("导入 {0} 个播放集", { 0: selection.length })}
            </button>
          </>
        }
      >
        <div className="mods-transfer__list">
          {(official?.playsets || []).map((item) => (
            <label className="mods-transfer__item" key={item.sourceId}>
              <input
                type="checkbox"
                checked={selection.includes(item.sourceId)}
                onChange={(event) =>
                  setSelection((current) =>
                    event.target.checked
                      ? [...current, item.sourceId]
                      : current.filter((id) => id !== item.sourceId),
                  )
                }
              />
              <span>{item.name}</span>
              <span className="mods-panel__note">{item.modCount}</span>
            </label>
          ))}
        </div>
      </Dialog>
      ) : null}

      {transfer === "import" ? (
        <Dialog
          title={t("从 JSON 导入")}
          onClose={() => setTransfer(null)}
          footer={
            <>
              <button
                type="button"
                className="ui-btn"
                onClick={() => setTransfer(null)}
              >
                {t("取消")}
              </button>
              <button
                type="button"
                className="ui-btn ui-btn--gold-outline"
                disabled={!json.trim()}
                onClick={importText}
              >
                {t("导入 JSON")}
              </button>
            </>
          }
        >
          <form
            className="mods-transfer"
            onSubmit={(event) => {
              event.preventDefault();
              if (!json.trim()) return;
              importText();
            }}
          >
            <textarea
              id="playset-json"
              ref={jsonRef}
              aria-label={t("播放集 JSON")}
              aria-describedby={
                transferError ? "playset-json-error" : undefined
              }
              aria-invalid={transferError ? "true" : undefined}
              value={json}
              onChange={(event) => {
                setJson(event.target.value);
                setTransferError("");
              }}
            />
            {transferError ? (
              <p id="playset-json-error" role="alert">
                {transferError}
              </p>
            ) : null}
          </form>
        </Dialog>
      ) : null}

      {transfer === "export" ? (
        <Dialog
          title={t("导出当前播放集（JSON）")}
          onClose={() => setTransfer(null)}
          footer={
            <button
              type="button"
              className="ui-btn"
              onClick={() => setTransfer(null)}
            >
              {t("关闭")}
            </button>
          }
        >
          <textarea aria-label={t("播放集 JSON")} readOnly value={json} />
        </Dialog>
      ) : null}
    </div>
  );
}
