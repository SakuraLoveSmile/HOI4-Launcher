import React, { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  FlaskConical,
  LoaderCircle,
  Play,
  TriangleAlert,
} from "lucide-react";
import { useI18n } from "../i18n.jsx";
import ChangesOverlay from "./ChangesOverlay.jsx";
import Menu from "../ui/Menu.jsx";
import { libraryModIds, workshopWaitState } from "../workshop-wait.mjs";
import "./shell.css";

function clock(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = String(Math.floor(total / 3600)).padStart(2, "0");
  const minutes = String(Math.floor((total % 3600) / 60)).padStart(2, "0");
  const seconds = String(total % 60).padStart(2, "0");
  return hours + ":" + minutes + ":" + seconds;
}

// Sidebar launch dock (docs/ui-refactor/shell.md 3). Five states in P2: ready,
// blocked, starting, running, crashed. "Has changes" (P4a), "triaging" (P4c) and
// "waiting for workshop updates" (P4g) are added by their phases.
export default function LaunchDock({ app }) {
  const { t } = useI18n();
  const {
    active,
    api,
    busy,
    canLaunch,
    enabled,
    exitFailure,
    isBusy,
    launch,
    launchBlocker,
    launchBlockerKind,
    launchPending,
    missing,
    openPage,
    persist,
    removeMissingMembers,
    settings,
    state,
  } = app;
  const [modeOpen, setModeOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  // Contract 15.3: the dock reads Steam's own item states, then polls only while a
  // download can still change the shown percentage. A focus read covers the user
  // coming back from the Steam client.
  const [steamItems, setSteamItems] = useState([]);
  const [skipWorkshopOnce, setSkipWorkshopOnce] = useState(false);
  const checkWorkshop =
    settings?.launcherPreferences?.checkWorkshopBeforeLaunch !== false;
  const activePlaysetId = active?.id || "";
  // Contract 14.1: stack the launch and mode segments when their natural text
  // widths do not fit. Every hook lives above the first early return.
  const { language } = useI18n();
  const launchRef = useRef(null);
  const mainMeasure = useRef(null);
  const modeMeasure = useRef(null);
  const [stacked, setStacked] = useState(false);
  const mainLabel =
    app.launchPending || app.busy === "launch" ? t("正在启动…") : t("启动游戏");
  const uiScale = app.settings?.launcherPreferences?.uiScale ?? 100;
  const modeLabelForMeasure =
    app.settings?.launchMode === "debug" ? t("调试") : t("标准");
  useEffect(() => {
    const measure = () => {
      const container = launchRef.current;
      if (!container) return;
      const available = container.clientWidth;
      if (!available) return;
      const mainWidth = (mainMeasure.current?.offsetWidth || 0) + 14 + 8 + 20;
      const modeWidth = Math.max(
        56,
        (modeMeasure.current?.offsetWidth || 0) + 20,
      );
      setStacked(mainWidth + modeWidth > available);
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (launchRef.current) observer.observe(launchRef.current);
    document.fonts?.ready.then(measure).catch(() => {});
    return () => observer.disconnect();
  }, [mainLabel, modeLabelForMeasure, language, uiScale]);

  useEffect(() => {
    if (!checkWorkshop || typeof api?.getSteamState !== "function") {
      setSteamItems([]);
      return undefined;
    }
    let alive = true;
    const read = () => {
      Promise.resolve(api.getSteamState())
        .then((next) => {
          if (alive && next)
            setSteamItems(Array.isArray(next.items) ? next.items : []);
        })
        .catch(() => {
          /* The dock simply stays ready when Steam is unavailable. */
        });
    };
    read();
    window.addEventListener("focus", read);
    return () => {
      alive = false;
      window.removeEventListener("focus", read);
    };
  }, [checkWorkshop, activePlaysetId, api]);

  const workshopWait = checkWorkshop
    ? workshopWaitState(active?.modIds || [], steamItems, {
        skip: libraryModIds(state?.mods),
      })
    : { waiting: false, count: 0, percent: 0 };
  useEffect(() => {
    if (!checkWorkshop || !workshopWait.waiting) return undefined;
    const read = () => {
      Promise.resolve(api.getSteamState?.())
        .then((next) => {
          if (next) setSteamItems(Array.isArray(next.items) ? next.items : []);
        })
        .catch(() => {});
    };
    const timer = setInterval(read, 5000);
    return () => clearInterval(timer);
  }, [checkWorkshop, workshopWait.waiting, api]);

  const running = Boolean(state?.launchStatus?.running);
  // Order of precedence from the spec: running > starting > blocked > waiting >
  // triage > crashed > changes > ready.
  const starting = launchPending || busy === "launch";
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);
  // "仍然启动" skips exactly one launch check. Keep the bypass through the start-up
  // handshake so the wait state does not flip back before the game marks itself
  // running; reset after that attempt settles.
  useEffect(() => {
    if (skipWorkshopOnce && !starting && !running) setSkipWorkshopOnce(false);
  }, [skipWorkshopOnce, starting, running]);

  const changeCount = app.launchChanges?.items?.length || 0;

  if (!state) {
    return (
      <section className="dock" aria-label={t("启动游戏")}>
        <div className="dock__status">
          <LoaderCircle className="ui-btn__busy" aria-hidden="true" />
          {t("正在读取本地游戏与模组…")}
        </div>
      </section>
    );
  }

  const instances = settings.gameInstances?.length
    ? settings.gameInstances
    : [{ id: "default", name: t("默认版本"), version: state.game.version }];
  const activeInstanceId = settings.activeGameInstanceId || "default";
  const activeInstance =
    instances.find((instance) => instance.id === activeInstanceId) ||
    instances[0];
  const playsets = settings.playsets || [];
  const dlcItems = state.dlc?.items || [];
  const disabledDlc = new Set(state.dlc?.disabledIds || []);
  const enabledDlc = dlcItems.filter(
    (item) => !disabledDlc.has(item.id),
  ).length;

  // Order of precedence from the spec (shell.md 3.1): running > starting > blocked
  // > waiting > triage > crashed > changes > ready.
  const blocked = !running && !starting && Boolean(launchBlocker);
  const waiting =
    !running &&
    !starting &&
    !blocked &&
    !skipWorkshopOnce &&
    workshopWait.waiting;
  const crashed =
    !running &&
    !starting &&
    !blocked &&
    !waiting &&
    Boolean(exitFailure?.crashed);

  const mode = settings.launchMode === "debug" ? "debug" : "normal";
  const modeLabel = mode === "debug" ? t("调试") : t("标准");

  // shell.md 3: the dock calls `api.launchGame()` with no arguments; the launch mode
  // is the saved `launchMode` setting (the mode menu writes it), and the main process
  // rejects unknown request keys, so a `{ mode }` argument used to block every launch.
  function startGame(extra) {
    return launch(extra);
  }

  const fixTarget = () => {
    if (launchBlockerKind === "missing-mods") {
      openPage("mods", { status: "problem" });
      return;
    }
    if (launchBlockerKind === "dlc") {
      openPage("dlc");
      return;
    }
    if (launchBlockerKind === "projects") {
      openPage("mods");
      return;
    }
    if (launchBlockerKind === "game-dir" || launchBlockerKind === "storage") {
      openPage("settings", { group: "game" });
    }
  };
  // Crash triage (crash-triage.md 3): while a session runs the dock becomes the test
  // launcher — one button, no mode split, and a way back into the page.
  if (app.triage?.status === "running") {
    const round = app.triageRound || 1;
    return (
      <section className="dock dock--triage" aria-label={t("启动游戏")}>
        <div className="dock__field">
          <span className="dock__label">{t("游戏版本")}</span>
          <select
            className="dock__select"
            translate="no"
            aria-label={t("游戏版本")}
            value={activeInstanceId}
            disabled
          >
            <option value={activeInstanceId}>{t("排查中")}</option>
          </select>
        </div>
        <div className="dock__field">
          <span className="dock__label">{t("播放集")}</span>
          <div className="dock__triage-playset">
            <FlaskConical aria-hidden="true" size={14} />
            <span>
              {t("排查 · {0}", { 0: app.triage.source?.playsetName || "" })}
            </span>
          </div>
        </div>
        <button
          type="button"
          className="dock__triage-link"
          onClick={() => openPage("triage")}
        >
          {t("本轮启用 {0} 个模组", { 0: app.triageRoundMods || 0 })}
        </button>
        <button
          type="button"
          className="dock__launch dock__launch--triage"
          disabled={Boolean(busy) || running}
          onClick={() =>
            app.perform("launch-triage", () => api.launchGame({ triage: true }))
          }
        >
          <Play aria-hidden="true" size={16} />
          {t("启动测试")}
        </button>
        <p className="dock__status dock__status--triage">
          {t("排查中 · 第 {0} 轮", { 0: round })}
        </p>
      </section>
    );
  }

  const showFix = [
    "missing-mods",
    "dlc",
    "projects",
    "game-dir",
    "storage",
  ].includes(launchBlockerKind);

  return (
    <section className="dock" aria-label={t("启动游戏")}>
      <div className="dock__field">
        <span className="dock__label">{t("游戏版本")}</span>
        <select
          className="dock__select"
          translate="no"
          aria-label={t("游戏版本")}
          value={activeInstanceId}
          disabled={isBusy || running}
          onChange={(event) => app.switchInstance(event.target.value)}
        >
          {instances.map((instance) => (
            <option key={instance.id} value={instance.id}>
              {instance.name}
              {instance.version || state.game.version
                ? " · " + (instance.version || state.game.version)
                : ""}
            </option>
          ))}
        </select>
      </div>

      <div className="dock__field">
        <span className="dock__label">{t("播放集")}</span>
        <select
          className="dock__select"
          data-dock-select="playset"
          translate="no"
          aria-label={t("播放集")}
          value={active?.id || ""}
          disabled={isBusy || running}
          onChange={(event) =>
            persist(
              { activePlaysetId: event.target.value },
              t("已切换模组播放集"),
            )
          }
        >
          {playsets.map((playset) => (
            <option key={playset.id} value={playset.id}>
              {playset.name}
            </option>
          ))}
        </select>
      </div>

      <button
        type="button"
        className="dock__summary"
        onClick={() => openPage("mods")}
      >
        {t("{0} 个模组 · {1} 个 DLC", { 0: enabled.length, 1: enabledDlc })}
      </button>

      {running ? (
        <div className="dock__running" role="status">
          {t("游戏运行中")}
        </div>
      ) : (
        <div
          ref={launchRef}
          className={
            "dock__launch" +
            (blocked || waiting ? " dock__launch--blocked" : "") +
            (waiting ? " dock__launch--waiting" : "") +
            (stacked ? " dock__launch--stacked" : "")
          }
        >
          {/* Contract 14.1: measure the natural text widths, never a language list. */}
          <span className="dock__measure" aria-hidden="true">
            <span ref={mainMeasure} className="dock__measure-main">
              {starting ? t("正在启动…") : t("启动游戏")}
            </span>
            <span ref={modeMeasure} className="dock__measure-mode">
              {modeLabel}
            </span>
          </span>
          <button
            type="button"
            className="dock__launch-main"
            disabled={!canLaunch || isBusy || launchPending || waiting}
            onClick={() => startGame()}
          >
            {starting ? (
              <LoaderCircle className="ui-btn__busy" aria-hidden="true" />
            ) : (
              <Play aria-hidden="true" fill="currentColor" strokeWidth={0} />
            )}
            {starting ? t("正在启动…") : t("启动游戏")}
          </button>
          <button
            type="button"
            className="dock__launch-mode"
            aria-label={t("启动模式")}
            aria-haspopup="menu"
            aria-expanded={modeOpen}
            disabled={!canLaunch || isBusy || launchPending || waiting}
            onClick={() => setModeOpen((open) => !open)}
          >
            {modeLabel}
            <ChevronDown aria-hidden="true" />
          </button>
          <Menu
            open={modeOpen}
            onClose={() => setModeOpen(false)}
            onSelect={(id) => persist({ launchMode: id })}
            label={t("启动模式")}
            className="dock__menu"
            items={[
              {
                id: "normal",
                label: t("标准模式"),
                checked: mode === "normal",
              },
              { id: "debug", label: t("调试模式"), checked: mode === "debug" },
            ]}
          />
        </div>
      )}

      {running ? (
        <div className="dock__status">
          <span className="dock__status-dot" />
          {t("已运行 {0}", {
            0: clock(now - (state.launchStatus.startedAt || now)),
          })}
        </div>
      ) : blocked ? (
        <div className="dock__next">
          <div className="dock__status dock__status--warn">
            <TriangleAlert aria-hidden="true" />
            <span>{launchBlocker}</span>
          </div>
          {showFix ? (
            <button type="button" className="dock__link" onClick={fixTarget}>
              {t("去处理")}
              <ArrowRight aria-hidden="true" size={12} />
            </button>
          ) : null}
          {missing.length ? (
            <button
              type="button"
              className="dock__link"
              onClick={() => app.removeMissingMembers()}
            >
              {t("移除缺失项")}
            </button>
          ) : null}
        </div>
      ) : waiting ? (
        <div className="dock__next">
          <div className="dock__status dock__status--warn">
            <span className="dock__status-dot dock__status-dot--warn" />
            <span>
              {t("{0} 个模组正在更新（{1}%）", {
                0: workshopWait.count,
                1: workshopWait.percent,
              })}
            </span>
          </div>
          <button
            type="button"
            className="dock__link"
            onClick={() => {
              setSkipWorkshopOnce(true);
              startGame();
            }}
          >
            {t("仍然启动")}
            <ArrowRight aria-hidden="true" size={12} />
          </button>
        </div>
      ) : crashed ? (
        <div className="dock__next">
          <div className="dock__status dock__status--bad">
            <TriangleAlert aria-hidden="true" />
            <span>
              {t("游戏启动后异常退出（{0}）", {
                0: exitFailure.hex || exitFailure.code,
              })}
            </span>
          </div>
          <button
            type="button"
            className="dock__link"
            onClick={async () => {
              await persist({ launchMode: "debug" });
              launch();
            }}
          >
            {t("以调试模式重试")}
          </button>
        </div>
      ) : starting ? (
        <div className="dock__status">
          <span className="dock__status-dot" />
          {t("正在启动…")}
        </div>
      ) : changeCount && app.launchChanges?.baseline ? (
        // mods-safety 3.1: the whole line is the button that opens the change list.
        <button
          type="button"
          className="dock__status dock__status--changes"
          aria-expanded={app.changesOpen}
          aria-controls="launch-changes"
          onClick={() => app.setChangesOpen(!app.changesOpen)}
        >
          <span className="dock__status-dot dock__status-dot--warn" />
          {t("自上次启动以来 {0} 处变化", { 0: changeCount })}
          <ChevronUp aria-hidden="true" size={12} />
        </button>
      ) : (
        <div className="dock__status">
          <span className="dock__status-dot" />
          {state.game?.found ? t("游戏已就绪") : t("等待配置游戏目录")}
        </div>
      )}
      {changeCount && app.changesOpen && app.launchChanges?.baseline ? (
        <ChangesOverlay
          changes={app.launchChanges}
          busy={Boolean(busy)}
          onClose={() => app.setChangesOpen(false)}
          onRestore={() => app.restorePlaysetBaseline()}
        />
      ) : null}
    </section>
  );
}
