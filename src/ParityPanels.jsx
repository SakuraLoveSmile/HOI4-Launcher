import { useI18n, T } from "./i18n.jsx";
import React, { useEffect, useRef, useState } from "react";
import { useRememberedView } from "./view-state.js";
import { nextIndex, columnsOf } from "./grid-nav.mjs";
import { dlcSource } from "./dlc-source.mjs";
import { bulkAddState } from "./bulk-add.mjs";
import { explainEmpty } from "./library-empty.mjs";
import {
  ArrowRight,
  Check,
  Copy,
  Download,
  FileJson,
  FolderInput,
  History,
  Layers3,
  Monitor,
  Package,
  Plus,
  Search,
  ShieldCheck,
  Upload,
  X,
} from "lucide-react";
const settingLabels = {
  display_mode: "显示模式",
  display_index: "显示器",
  vsync: "垂直同步",
  fullscreen_resolution: "全屏分辨率",
  windowed_resolution: "窗口分辨率",
  refreshRate: "刷新率",
  renderer: "渲染器",
  language: "游戏语言",
};
const valueLabels = {
  fullscreen: "全屏",
  borderless_fullscreen: "无边框全屏",
  windowed: "窗口",
  dx11: "DirectX 11",
  dx9_compat: "DirectX 9（兼容）",
  opengl: "OpenGL",
};
const categoryLabels = {
  content: "内容包",
  expansion: "扩展包",
  music: "音乐",
  unit: "单位包",
  cosmetic: "外观",
};
export function DlcPanel({ state, active, persist, busy, onBulk = null }) {
  const { t, message, locale } = useI18n();
  const [view, setView] = useRememberedView("dlc-panel", {
    query: "",
    filter: "all",
  });
  const { query, filter } = view;
  const setQuery = (query) => setView({ query });
  const setFilter = (filter) => setView({ filter });
  const [confirmDisable, setConfirmDisable] = useState(false);
  const [confirmEnable, setConfirmEnable] = useState(false);
  // 42 switches used to be 42 tab stops: reaching the last DLC took 43 presses.
  // One card is in the tab order and arrows walk the grid, matching the mod
  // lists.
  const gridRef = useRef(null);
  const [stopId, setStopId] = useState(null);
  const dlc = state.dlc || {
    items: [],
    disabledIds: [],
  };
  const disabled = new Set(
    active.disabledDlcIds ?? state.settings.disabledDlcIds ?? dlc.disabledIds,
  );
  const inFilter = (item, value) =>
    value === "all" ||
    (value === "enabled" ? !disabled.has(item.id) : disabled.has(item.id));
  const visible = dlc.items.filter(
    (item) =>
      item.name.toLowerCase().includes(query.toLowerCase()) &&
      inFilter(item, filter),
  );
  // The DLC page has the same two-dimension filter as the mod library (status tabs +
  // search), so an empty grid has to name the dimension that actually emptied it:
  // "配置游戏目录并完成 Steam 下载后，刷新本地资料" cannot help when 已停用 is simply
  // empty because every DLC is enabled (measured in round 45).
  const empty = explainEmpty({
    query,
    source: filter,
    status: "all",
    countWith: (patch) =>
      dlc.items.filter(
        (item) =>
          item.name
            .toLowerCase()
            .includes((patch.query ?? query).toLowerCase()) &&
          inFilter(item, patch.source ?? filter),
      ).length,
  });
  // The mirror image of 停用筛选结果: how many *currently visible* DLCs a press of
  // 启用筛选结果 would turn on. Same rule as the mods page (src/bulk-add.mjs).
  const enableCount = visible.filter(
    (item) => disabled.has(item.id) && item.installed,
  ).length;
  const enableBulk = bulkAddState(enableCount);
  // Keep the remembered stop inside the current results, so filtering cannot
  // leave the grid with no reachable card.
  const stop = visible.some((item) => item.id === stopId)
    ? stopId
    : visible[0]?.id;
  function moveFocus(event, id) {
    const index = visible.findIndex((item) => item.id === id);
    const cards = gridRef.current
      ? [...gridRef.current.querySelectorAll(".dlc-card")]
      : [];
    const target = nextIndex(
      event.key,
      index,
      visible.length,
      columnsOf(cards),
    );
    if (target < 0) return;
    event.preventDefault();
    const node = cards[target];
    if (!node) return;
    setStopId(visible[target].id);
    node.querySelector('[role="switch"]')?.focus();
    node.scrollIntoView({ block: "nearest" });
  }
  function save(ids, clearUnmapped = false) {
    return persist(
      {
        playsets: state.settings.playsets.map((item) =>
          item.id === active.id
            ? {
                ...item,
                disabledDlcIds: [...new Set(ids)],
                ...(clearUnmapped
                  ? {
                      unmappedDlcIds: [],
                    }
                  : {}),
              }
            : item,
        ),
      },
      "此播放集的 DLC 选择已保存",
    );
  }
  // A playset starts out following the game's own dlc_load.json
  // (`disabledDlcIds: null`). The first toggle pins an explicit list, and pinning is
  // one-way: toggling back writes `[]`, an explicit *empty* list, which permanently
  // drops whatever the game file had disabled. Say which mode the switches show.
  const source = dlcSource({
    playsetDisabledDlcIds: active.disabledDlcIds,
    globalDisabledDlcIds: state.settings.disabledDlcIds,
    fileDisabledIds: dlc.disabledIds,
  });
  return (
    <>
      <div className="feature-intro">
        <Package size={20} />
        <div>
          <strong translate="no">{active.name}</strong>
          <p>
            <T id={"DLC 选择随播放集独立保存，在下一次启动时应用。"} />
          </p>
          {/* Which set the switches are showing right now, and what the first
              toggle does to it. Without this the page silently switches from
              "follow the game" to "this playset decides". */}
          <p className="feature-intro-source">
            {source.inherited ? (
              <T
                id={
                  "当前跟随游戏自身的 DLC 开关（已停用 {0} 个）；在这里改动后，此播放集将改为自行保存。"
                }
                values={[source.disabledCount]}
              />
            ) : (
              <T
                id={"此播放集正在使用自己的 DLC 选择，不再跟随游戏自身的开关。"}
              />
            )}
          </p>
        </div>
        <span>
          <T
            id={"{0} / {1} 已启用"}
            values={[
              dlc.items.filter(
                (item) => item.installed && !disabled.has(item.id),
              ).length,
              dlc.items.length,
            ]}
          />
        </span>
      </div>
      {!!active.unmappedDlcIds?.length && (
        <div className="warning-banner">
          <span>
            <T
              id={"导入的播放集有 {0} 个 DLC 未在此安装中找到：{1}"}
              values={[
                active.unmappedDlcIds.length,
                active.unmappedDlcIds.join("、"),
              ]}
            />
          </span>
          <button disabled={busy} onClick={() => save([...disabled], true)}>
            <T id={"按本地 DLC 重新保存"} />
          </button>
        </div>
      )}
      <section className="panel">
        <div className="mods-tools">
          <div className="source-tabs">
            {[
              ["all", t("全部 DLC")],
              ["enabled", t("已启用")],
              ["disabled", t("已停用")],
            ].map(([key, label]) => (
              <button
                key={key}
                className={filter === key ? "selected" : ""}
                aria-pressed={filter === key}
                onClick={() => setFilter(key)}
              >
                {t(label)}
              </button>
            ))}
          </div>
          <div className="search-input">
            <Search size={16} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label={t("搜索 DLC")}
              placeholder={t("搜索扩展包、内容或音乐…")}
            />
            {query && (
              <button aria-label={t("清空搜索")} onClick={() => setQuery("")}>
                <X size={14} />
              </button>
            )}
          </div>
        </div>
        <div className="list-labels">
          <span>
            <T id={"已安装内容 / {0} 项"} values={[visible.length]} />
          </span>
          <div>
            <button
              disabled={busy || !visible.some((item) => disabled.has(item.id))}
              onClick={() =>
                enableBulk.confirm
                  ? setConfirmEnable(true)
                  : save(
                      [...disabled].filter(
                        (id) =>
                          !visible.some(
                            (item) => item.id === id && item.installed,
                          ),
                      ),
                    )
              }
            >
              {/* Mirror of 停用筛选结果: both directions state the affected count
                  before the press, and both ask first for a large change. Round 32
                  found the disable direction confirming while the enable direction
                  acted immediately with no count. Both ids stay literal so the i18n
                  coverage check can see every string used in JSX. */}
              {enableBulk.showCount ? (
                <T id={"启用 {0} 个 DLC"} values={[enableBulk.count]} />
              ) : (
                <T id={"启用筛选结果"} />
              )}
            </button>
            <span>·</span>
            <button
              disabled={busy || !visible.length}
              onClick={() => setConfirmDisable(true)}
            >
              <T id={"停用筛选结果"} />
            </button>
          </div>
        </div>
        {confirmDisable && (
          <div
            className="playset-confirm dlc-confirm"
            role="alertdialog"
            aria-label={t("停用筛选结果")}
          >
            <span>
              <T
                id="将停用筛选出的 {0} 个 DLC；DLC 选择随播放集保存，可随时重新启用。"
                values={[
                  visible.filter(
                    (item) => !disabled.has(item.id) && item.installed,
                  ).length,
                ]}
              />
            </span>
            <div>
              <button
                className="button subtle"
                disabled={busy}
                onClick={() => setConfirmDisable(false)}
              >
                <T id="取消" />
              </button>
              <button
                className="button primary"
                disabled={busy}
                onClick={() => {
                  setConfirmDisable(false);
                  const label = t("已停用 {0} 个 DLC", { 0: visible.length });
                  if (onBulk)
                    onBulk(
                      [...disabled, ...visible.map((item) => item.id)],
                      label,
                    );
                  else save([...disabled, ...visible.map((item) => item.id)]);
                }}
              >
                <T id="停用这些 DLC" />
              </button>
            </div>
          </div>
        )}
        {confirmEnable && (
          <div
            className="playset-confirm dlc-confirm"
            role="alertdialog"
            aria-label={t("启用筛选结果")}
          >
            <span>
              <T
                id="将启用筛选出的 {0} 个 DLC；DLC 选择随播放集保存，可随时重新停用。"
                values={[enableCount]}
              />
            </span>
            <div>
              <button
                className="button subtle"
                disabled={busy}
                onClick={() => setConfirmEnable(false)}
              >
                <T id="取消" />
              </button>
              <button
                className="button primary"
                disabled={busy}
                onClick={() => {
                  setConfirmEnable(false);
                  const next = [...disabled].filter(
                    (id) =>
                      !visible.some((item) => item.id === id && item.installed),
                  );
                  const label = t("已启用 {0} 个 DLC", { 0: visible.length });
                  if (onBulk) onBulk(next, label);
                  else save(next);
                }}
              >
                <T id="启用这些 DLC" />
              </button>
            </div>
          </div>
        )}
        <div className="dlc-grid" ref={gridRef}>
          {visible.map((item) => (
            <article className="dlc-card" key={item.id}>
              <div className={`dlc-symbol category-${item.category}`}>
                <Package size={24} />
              </div>
              <div>
                <h3 translate="no">{item.name}</h3>
                <p>
                  {t(categoryLabels[item.category] || item.category)}
                  {!item.installed && t(" · 文件缺失")}
                </p>
              </div>
              <button
                role="switch"
                aria-label={`${disabled.has(item.id) ? t("启用") : t("停用")} DLC ${item.name}`}
                aria-checked={!disabled.has(item.id) && item.installed}
                className="toggle"
                tabIndex={item.id === stop ? 0 : -1}
                disabled={busy || !item.installed}
                onFocus={() => setStopId(item.id)}
                onKeyDown={(event) => moveFocus(event, item.id)}
                onClick={() =>
                  save(
                    disabled.has(item.id)
                      ? [...disabled].filter((id) => id !== item.id)
                      : [...disabled, item.id],
                  )
                }
              >
                <span />
              </button>
            </article>
          ))}
        </div>
        {!visible.length && (
          <div className="empty-state">
            <Package size={32} />
            <h3>
              {dlc.items.length ? t("没有匹配的 DLC") : t("尚未发现 DLC 内容")}
            </h3>
            {/* Name the filter that emptied the grid instead of telling the user to
                configure a game directory that is already configured. */}
            <p>
              {!dlc.items.length ? (
                <T id={"配置游戏目录并完成 Steam 下载后，刷新本地资料。"} />
              ) : empty.unfiltered ? (
                <T id={"没有 DLC 内容。"} />
              ) : (
                <T
                  id={"当前筛选没有匹配项：{0}"}
                  values={[
                    empty.causes
                      .map((cause) =>
                        cause === "query" ? t("搜索关键词") : t("DLC 筛选"),
                      )
                      .join("、"),
                  ]}
                />
              )}
            </p>
            {empty.canReset && (
              <button
                className="button subtle"
                disabled={busy}
                onClick={() => setView({ query: "", filter: "all" })}
              >
                <X size={14} />
                <T id="清除筛选" />
              </button>
            )}
          </div>
        )}
        <div className="panel-footnote">
          <ShieldCheck size={15} />
          <span>
            <T
              id={"这里管理本地内容的启用状态；拥有权限仍由游戏与 Steam 验证。"}
            />
          </span>
        </div>
      </section>
    </>
  );
}
export function GameOptionsPanel({ state, persist, api, busy }) {
  const { t, message, locale } = useI18n();
  const [displays, setDisplays] = useState([]);
  const [displayError, setDisplayError] = useState("");
  useEffect(() => {
    let mounted = true;
    api
      .getDisplays?.()
      .then((result) => mounted && setDisplays(result))
      .catch((error) => mounted && setDisplayError(error.message));
    return () => {
      mounted = false;
    };
  }, [api]);
  const data = state.gameOptions;
  if (!data?.layout) return null;
  const values = {
    ...(data.persistedValues || data.values),
    ...state.settings.gameOptions,
  };
  const activeDisplay =
    displays.find((item) => item.index === Number(values.display_index ?? 0)) ||
    displays[0];
  function optionsFor(setting) {
    if (setting.options?.length)
      return setting.options.map((option) => ({
        ...option,
        label: valueLabels[option.value] || option.label,
      }));
    if (setting.name === "display_index")
      return displays.map((display) => ({
        value: String(display.index),
        label: `${display.index + 1} · ${display.name}${display.primary ? t("（主显示器）") : ""}`,
      }));
    if (setting.name.endsWith("_resolution"))
      return (activeDisplay?.resolutions || []).map((value) => ({
        value,
        label: value.replace("x", " × "),
      }));
    if (setting.name === "refreshRate")
      return (
        activeDisplay?.refreshRatesByResolution?.[
          values.fullscreen_resolution
        ] || [activeDisplay?.currentRefreshRate].filter(Boolean)
      ).map((value) => ({
        value: String(value),
        label: `${value} Hz`,
      }));
    return [];
  }
  function change(setting, value) {
    return persist(
      {
        gameOptions: {
          ...state.settings.gameOptions,
          [setting.name]: value,
        },
      },
      "游戏设置已保存，将在启动时应用",
    );
  }
  return (
    <section className="panel settings-panel game-options-panel">
      <div className="section-heading">
        <h2>
          <Monitor size={19} />
          <T id={"游戏设置"} />
        </h2>
        {Object.keys(state.settings.gameOptions || {}).length > 0 && (
          <button
            className="text-button"
            disabled={busy}
            onClick={() =>
              persist(
                {
                  gameOptions: {},
                },
                "已改为沿用游戏现有设置",
              )
            }
          >
            <T id={"沿用游戏现有设置"} />
          </button>
        )}
      </div>
      <p className="section-description">
        <T id={"按游戏提供的选项保存偏好，启动前自动备份原配置。"} />
      </p>
      {!state.game.found && (
        <p className="inline-note">
          <T id={"请先选择游戏目录。"} />
        </p>
      )}
      {data.layout.map((category) => (
        <div className="option-category" key={category.category}>
          <h3>
            {category.category === "Graphics"
              ? t("显示与图形")
              : category.category === "System"
                ? t("系统")
                : t(category.label)}
          </h3>
          <div className="option-grid">
            {category.settings.map((setting) => {
              const value = values[setting.name] ?? setting.default ?? "";
              let options = optionsFor(setting);
              if (
                value !== "" &&
                !options.some(
                  (option) => String(option.value) === String(value),
                )
              )
                options = [
                  {
                    value,
                    label: t("{0}（当前）", {
                      0: value,
                    }),
                  },
                  ...options,
                ];
              return (
                <label className="game-option" key={setting.name}>
                  <span>
                    {t(settingLabels[setting.name] || setting.label)}
                    {Object.hasOwn(
                      state.settings.gameOptions || {},
                      setting.name,
                    ) && (
                      <small>
                        <T id={"已保存偏好"} />
                      </small>
                    )}
                  </span>
                  {setting.type === "toggle" ? (
                    <button
                      type="button"
                      role="switch"
                      className="toggle"
                      aria-label={t(
                        settingLabels[setting.name] || setting.label,
                      )}
                      aria-checked={Boolean(value)}
                      disabled={busy || !state.game.found}
                      onClick={() => change(setting, !value)}
                    >
                      <span />
                    </button>
                  ) : (
                    <select
                      aria-label={t(
                        settingLabels[setting.name] || setting.label,
                      )}
                      value={String(value)}
                      disabled={busy || !state.game.found || !options.length}
                      onChange={(e) => change(setting, e.target.value)}
                    >
                      {value === "" && (
                        <option value="">
                          <T id={"沿用游戏默认"} />
                        </option>
                      )}
                      {options.map((option) => (
                        <option
                          key={String(option.value)}
                          value={String(option.value)}
                        >
                          {t(option.label)}
                        </option>
                      ))}
                    </select>
                  )}
                </label>
              );
            })}
          </div>
        </div>
      ))}
      {message(displayError) && (
        <p className="inline-note">
          <T
            id={"显示器选项读取失败：{0}。现有选项仍会保留。"}
            values={[message(displayError)]}
          />
        </p>
      )}
    </section>
  );
}
export function ContinueCard({ state, canLaunch, onLaunch }) {
  const { t, message, locale } = useI18n();
  const save = state.continueGame;
  return (
    <section className="continue-card">
      <div className="continue-icon">
        <History size={21} />
      </div>
      <div>
        <span>
          <T id={"继续上次战役"} />
        </span>
        <h3>{save?.available ? save.title : t("尚无可继续的存档")}</h3>
        <p>
          {save?.available
            ? `${save.remote ? t("Steam 云存档") : t("本地存档")} · ${save.filename}`
            : message(save?.reason) || t("尚无可继续的存档")}
        </p>
      </div>
      <button
        className="button subtle"
        disabled={!canLaunch || !save?.available}
        onClick={() =>
          onLaunch({
            resume: true,
          })
        }
      >
        <T id={"继续游戏"} />
        <ArrowRight size={16} />
      </button>
    </section>
  );
}
export function PlaysetTransfer({
  children,
  api,
  state,
  active,
  onState,
  perform,
  busy,
  Dialog,
  onCreateMod,
}) {
  const { t, message, locale } = useI18n();
  const [mode, setMode] = useState(null);
  const [official, setOfficial] = useState(null);
  const [selection, setSelection] = useState([]);
  const [json, setJson] = useState("");
  const [exportData, setExportData] = useState(null);
  // A rejected document used to surface only in the corner toast: the dialog
  // stayed open with the text intact, but the reason sat ~215 px below it with no
  // marker on the field and focus fell back to <body>. Keep the reason in the
  // dialog, next to the textarea that has to be fixed.
  const [importError, setImportError] = useState("");
  const jsonRef = useRef(null);
  async function runImport(task, success) {
    setImportError("");
    return perform(
      "import",
      async () => {
        try {
          return await task();
        } catch (error) {
          // Same cleanup App.perform applies to the toast: the raw IPC wrapper
          // ("Error invoking remote method '…'") is noise in a dialog.
          setImportError(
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
      // A function lets the caller derive the message from what actually happened
      // (an import may land under a different name), a string stays a fixed toast.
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
      setMode("official");
      return result;
    });
  }
  async function importSelected() {
    await perform(
      "import",
      async () => {
        const result = await api.importOfficialPlaysets(selection);
        onState(result.state);
        setMode(null);
        return result;
      },
      "官方播放集已导入",
    );
  }
  async function importText(event) {
    event.preventDefault();
    // Round 44: the backend now takes the next free name when the document's name is
    // already used (a re-import of your own export used to add a second identical
    // "自用"). The toast has to say where the import landed, or the rename looks like a
    // bug — so it is derived from the resulting state, not hard-coded.
    let requested = "";
    try {
      const parsedDocument = JSON.parse(json);
      if (typeof parsedDocument?.name === "string")
        requested = parsedDocument.name;
    } catch {
      requested = "";
    }
    await runImport(
      async () => {
        const result = await api.importPlayset(json);
        onState(result);
        setImportError("");
        setMode(null);
        return result;
      },
      (result) => {
        const imported = result?.settings?.playsets?.find(
          (item) => item.id === result.settings.activePlaysetId,
        );
        if (!imported?.name) return "播放集已导入";
        return requested.trim() && requested.trim() !== imported.name
          ? t("已导入为「{0}」，因为已有同名播放集。", { 0: imported.name })
          : t("播放集已导入为「{0}」", { 0: imported.name });
      },
    );
  }
  async function exportCurrent() {
    await perform("export", async () => {
      const result = await api.exportPlayset(active.id);
      setExportData(result);
      setJson(JSON.stringify(result.document, null, 2));
      setImportError("");
      setMode("export");
      return result;
    });
  }
  return (
    <>
      <div className="transfer-toolbar">
        <button
          className="button subtle"
          disabled={busy}
          onClick={openOfficial}
        >
          <FolderInput size={15} />
          <T id={"导入官方播放集"} />
        </button>
        <button
          className="button subtle"
          disabled={busy}
          onClick={() => {
            setJson("");
            setImportError("");
            setMode("import");
          }}
        >
          <Upload size={15} />
          <T id={"导入 JSON"} />
        </button>
        <button
          className="button subtle"
          disabled={busy}
          onClick={exportCurrent}
        >
          <Download size={15} />
          <T id={"导出当前播放集"} />
        </button>
        {onCreateMod && (
          <button
            className="button subtle"
            disabled={busy || state.launchStatus?.running}
            onClick={onCreateMod}
          >
            <Plus size={15} />
            <T id={"创建本地模组"} />
          </button>
        )}
        {children}
        <span>
          <T id={"兼容官方播放集格式"} />
        </span>
      </div>
      {mode && (
        <Dialog
          title={
            mode === "official"
              ? t("导入官方启动器播放集")
              : mode === "import"
                ? t("导入播放集 JSON")
                : t("导出当前播放集")
          }
          onClose={() => !busy && setMode(null)}
        >
          {mode === "official" ? (
            <>
              <p className="modal-description">
                <T
                  id={
                    "保留成员、启用状态、顺序和 DLC 选择。会创建新播放集，不修改官方数据。"
                  }
                />
              </p>
              {official.warnings.map((warning, index) => (
                <p className="inline-note" key={index}>
                  {message(warning)}
                </p>
              ))}
              <div className="official-playsets">
                {official.playsets.map((item) => (
                  <label className="official-playset" key={item.sourceId}>
                    <input
                      type="checkbox"
                      checked={selection.includes(item.sourceId)}
                      disabled={busy}
                      onChange={(e) =>
                        setSelection((previous) =>
                          e.target.checked
                            ? [...previous, item.sourceId]
                            : previous.filter((id) => id !== item.sourceId),
                        )
                      }
                    />
                    <span>
                      {item.name}
                      <small>
                        <T
                          id={"{0} 个成员 · {1} 个启用{2}"}
                          values={[
                            item.modOrder.length,
                            item.modIds.length,
                            item.isActive ? t(" · 官方当前播放集") : "",
                          ]}
                        />
                      </small>
                    </span>
                  </label>
                ))}
              </div>
              {!official.playsets.length && (
                <p className="inline-note">
                  <T id={"没有找到可导入的官方播放集。"} />
                </p>
              )}
              <div className="modal-actions">
                <button
                  className="button subtle"
                  onClick={() => setMode(null)}
                  disabled={busy}
                >
                  <T id={"取消"} />
                </button>
                <button
                  className="button primary"
                  disabled={busy || !selection.length}
                  onClick={importSelected}
                >
                  <T id={"导入 {0} 个播放集"} values={[selection.length]} />
                </button>
              </div>
            </>
          ) : (
            <form
              onSubmit={
                mode === "import" ? importText : (e) => e.preventDefault()
              }
            >
              <p className="modal-description">
                {mode === "import"
                  ? t(
                      "粘贴官方导出的播放集 JSON，或从文件导入。未安装的模组会保留为缺失项。",
                    )
                  : t(
                      "包含远程模组、启用状态和加载顺序。官方交换格式不包含本地模组及 DLC 选择。",
                    )}
              </p>
              {!!exportData?.omittedLocalMods.length && mode === "export" && (
                <p className="inline-note">
                  <T
                    id={"本次有 {0} 个本地模组不包含在导出文件中。"}
                    values={[exportData.omittedLocalMods.length]}
                  />
                </p>
              )}
              <textarea
                ref={jsonRef}
                className="json-textarea"
                aria-label={t("播放集 JSON")}
                value={json}
                readOnly={mode === "export"}
                onChange={(e) => {
                  setJson(e.target.value);
                  setImportError("");
                }}
                maxLength={4 * 1024 * 1024}
                spellCheck="false"
                aria-invalid={importError ? true : undefined}
                aria-describedby={
                  importError ? "playset-json-error" : undefined
                }
              />
              {importError && (
                <p className="inline-note" id="playset-json-error" role="alert">
                  {message(importError)}
                </p>
              )}
              <div className="modal-actions">
                {mode === "import" ? (
                  <>
                    <button
                      type="button"
                      className="button subtle"
                      disabled={busy}
                      onClick={() =>
                        runImport(async () => {
                          const result = await api.importPlaysetFile();
                          if (result) {
                            onState(result);
                            setImportError("");
                            setMode(null);
                          }
                          return result;
                        }, "播放集已导入")
                      }
                    >
                      <FileJson size={15} />
                      <T id={"选择文件"} />
                    </button>
                    <button
                      type="submit"
                      className="button primary"
                      disabled={busy || !json.trim()}
                    >
                      <T id={"导入 JSON"} />
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="button subtle"
                      onClick={() =>
                        perform(
                          "copy",
                          async () => {
                            if (api.copyText) await api.copyText(json);
                            else await navigator.clipboard.writeText(json);
                            return true;
                          },
                          "JSON 已复制",
                        )
                      }
                      disabled={busy}
                    >
                      <Copy size={15} />
                      <T id={"复制 JSON"} />
                    </button>
                    <button
                      type="button"
                      className="button primary"
                      disabled={busy}
                      onClick={() =>
                        perform(
                          "export",
                          () => api.exportPlaysetFile(active.id),
                          "播放集文件已保存",
                        )
                      }
                    >
                      <Download size={15} />
                      <T id={"保存文件"} />
                    </button>
                  </>
                )}
              </div>
            </form>
          )}
        </Dialog>
      )}
    </>
  );
}
