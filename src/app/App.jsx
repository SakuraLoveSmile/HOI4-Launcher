import { useI18n } from "../i18n.jsx";
import React, { useEffect, useRef, useState } from "react";
import { invalidateThumbnails } from "../ModThumbnail.jsx";
import { launchFailure } from "../launch-exit.mjs";
import { builtInLabel } from "../default-names.mjs";
import { captureFocus, restoreFocusWhenReady } from "../focus-keep.mjs";
import { duplicatePlaysetName, uniquePlaysetName } from "../playset-name.mjs";
import { deleteOutcome } from "../playset-delete.mjs";
import {
  createOrderQueue,
  dropIndex,
  mergeOrder,
  moveBy,
  moveTo,
  sameOrder,
} from "../member-order.mjs";
import { api } from "./env.js";
import nav from "./nav-items.js";
import { isLocked, keysForAction, runExclusive } from "./locks.js";
import {
  bindNavigation,
  openPage,
  scrollToTop,
  takeSteamRefresh,
} from "./navigation.js";
import ChangesOverlay from "../shell/ChangesOverlay.jsx";
import {
  installEscapeShortcut,
  installGlobalShortcuts,
  installUndoShortcut,
} from "./shortcuts.js";
import {
  clearPlaysetRecords,
  pushUndo,
  recordWrite,
  syncActivePlayset,
  undoLatest,
} from "./undo.js";
import HomePage from "../pages/home/HomePage.jsx";
import ModsPage from "../pages/mods/ModsPage.jsx";
import ProjectsPage from "../pages/projects/ProjectsPage.jsx";
import CampaignsPage from "../pages/campaigns/CampaignsPage.jsx";
import TriagePage from "../pages/triage/TriagePage.jsx";
import OnboardingPage from "../pages/onboarding/OnboardingPage.jsx";
import DlcPage from "../pages/dlc/DlcPage.jsx";
import DiscoverPage from "../pages/discover/DiscoverPage.jsx";
import PerformancePage from "../pages/performance/PerformancePage.jsx";
import SettingsPage from "../pages/settings/SettingsPage.jsx";
import AppShell from "../shell/AppShell.jsx";

// The artwork is static; memo keeps large SVG work out of ordinary state updates.
export default function App() {
  const { t, message, locale, setLanguage } = useI18n();
  const [state, setState] = useState(null);
  useEffect(() => {
    if (state)
      setLanguage(state.settings.launcherPreferences?.language || "zh-hans");
  }, [state?.settings.launcherPreferences?.language, setLanguage]);
  const [page, setPage] = useState("home");
  // Any activePlaysetId change makes old playset-scoped undo records describe a
  // playset the user has left — including switches made by the main process.
  useEffect(() => {
    const id = state?.settings?.activePlaysetId;
    if (id) syncActivePlayset(id);
  }, [state?.settings?.activePlaysetId]);
  // Parameters handed to the target page by openPage(); the pages that use them are
  // rewritten in P3, so for now they only travel with the navigation call.
  const [pageParams, setPageParams] = useState({});
  // Page switches start at the top: a shared scroll offset otherwise lands the
  // user mid-page on a shorter page (settings opened 2,000 px down, for example).
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const session = await api.getCrashTriage?.();
        if (!alive) return;
        // Keep the same object while nothing changed: re-rendering the dock every poll
        // swaps the launch button under the pointer.
        setTriage((previous) =>
          previous?.id === session?.id &&
          previous?.status === session?.status &&
          previous?.updatedAt === session?.updatedAt
            ? previous
            : session,
        );
        if (session?.status === "running") {
          const { deriveTriage, roundModIds } = await import(
            "../features/triage/triage.mjs"
          );
          const derived = deriveTriage(session);
          if (!alive) return;
          setTriageRound(derived.round);
          setTriageRoundMods(roundModIds(session, derived).length);
        }
      } catch {
        // A missing triage session is normal: nothing is being triaged.
      }
    };
    load();
    const timer = setInterval(load, 3000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [page]);

  // Contract 15.1: a profile that has never finished the wizard opens it instead of
  // the dashboard. Older files have no field and are treated as completed.
  useEffect(() => {
    if (!state) return;
    if (state.settings?.launcherPreferences?.onboardingCompleted === false)
      setPage("onboarding");
  }, [state]);

  // Contract 13.3: a notification or jump-list click moves the renderer.
  useEffect(() => {
    const off = api.onDesktopNavigate?.((payload) => {
      if (!payload?.page) return;
      setPageParams(payload.params || {});
      setPage(payload.page);
    });
    return () => off?.();
  }, []);

  useEffect(() => {
    scrollToTop();
    if (page !== "mods") setDepsOpen(false);
  }, [page]);
  // Esc closes exactly one layer, in reverse opening order (shell.md 6).
  useEffect(() => installEscapeShortcut(document), []);
  useEffect(
    () =>
      installUndoShortcut(async () => {
        const result = await undoLatest();
        if (!result.ok)
          setUndoNotice(
            result.reason === "empty"
              ? t("没有可以撤销的操作")
              : `${t("撤销失败：{0}", { 0: result.reason })}`,
          );
      }),
    [t],
  );
  useEffect(
    () =>
      bindNavigation((id, params) => {
        setPageParams(params || {});
        if (
          nav.some((item) => item.id === id) ||
          id === "triage" ||
          // The wizard is reachable from settings without being a sidebar page.
          id === "onboarding"
        )
          setPage(id);
      }),
    [],
  );
  const [busy, setBusy] = useState("loading");
  // Crash triage session (contract 10.1): the dock shows the test launcher while one
  // runs, so the session lives in the app shell, not only on the triage page.
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [depsOpen, setDepsOpen] = useState(false);
  const [triage, setTriage] = useState(null);
  const [triageRound, setTriageRound] = useState(1);
  const [triageRoundMods, setTriageRoundMods] = useState(0);
  // Tickets for read-only re-scans started after a mutation. A newer mutation or
  // refresh invalidates an older scan so a slower reply never restores old data.
  const scanTicket = useRef(0);
  // The focus handler is registered once, so it reaches the current rescan/busy
  // through refs instead of capturing the first render's closure.
  const rescanRef = useRef(() => {});
  const busyRef = useRef(true);
  const [loadError, setLoadError] = useState("");
  const [toast, setToast] = useState(null);
  // Round 65: a coverage scan can take a long time on a large library. Keep its report
  // in the shell so navigating away and back does not silently throw it away.
  const [coverageReport, setCoverageReport] = useState(null);

  // Optimistic load order. Reordering is the one editing gesture people repeat, and
  // a 398-member playset makes the repeat long: hundreds of presses to walk a mod to
  // the top. Measured in round 30, 20 rapid ↑ presses applied only 5 (gap 120 ms) or
  // 14 (gap 400 ms) of them, silently: a press during an in-flight save was dropped
  // by perform()'s lock, and the handler's captured `position` made two presses in
  // one tick compute the same target.
  //
  // The order now lives here optimistically while a write is in flight, so every press
  // sees the newest order, and consecutive presses coalesce into a single save.
  const [pendingOrder, setPendingOrder] = useState(null);
  const pendingOrderRef = useRef(null);
  const orderQueueRef = useRef(null);
  // The coalescing writer runs outside React's render cycle, so it reads the newest
  // settings through a ref instead of a captured value.
  const stateRef = useRef(null);
  stateRef.current = state;
  const [modal, setModal] = useState(null);
  const [name, setName] = useState("");
  const [copyMods, setCopyMods] = useState(false);
  const [launchPending, setLaunchPending] = useState(false);
  const [campaignReview, setCampaignReview] = useState(null);

  const [detailMod, setDetailMod] = useState(null);
  const [modContext, setModContext] = useState(null);
  // Pages put their title-row actions here so they land on the same line as the H1.
  const [pageActions, setPageActions] = useState(null);
  const [projectCreation, setProjectCreation] = useState(null);
  const [authoring, setAuthoring] = useState(null);
  const [publishing, setPublishing] = useState(null);
  const [onlineSource, setOnlineSource] = useState("workshop");
  useEffect(() => {
    if (
      !api.getLaunchStatus ||
      (!launchPending && !state?.launchStatus?.running)
    )
      return;
    let mounted = true;
    const timer = setInterval(
      () =>
        api
          .getLaunchStatus()
          .then((status) => {
            if (!mounted) return;
            setState((previous) =>
              previous
                ? {
                    ...previous,
                    launchStatus: status,
                  }
                : previous,
            );
            if (!status.running) setLaunchPending(false);
          })
          .catch(() => {}),
      2000,
    );
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, [launchPending, state?.launchStatus?.running]);
  useEffect(() => {
    let mounted = true;
    api
      .getState()
      .then((result) => {
        if (mounted) setState(result);
      })
      .catch((error) => {
        if (mounted) setLoadError(cleanError(error));
      })
      .finally(() => {
        if (mounted) setBusy("");
      });
    return () => {
      mounted = false;
    };
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timeout = setTimeout(
      () => setToast(null),
      toast.type === "error" ? 9000 : 5000,
    );
    return () => clearTimeout(timeout);
  }, [toast]);
  useEffect(() => {
    if (!launchPending) return;
    const timeout = setTimeout(() => setLaunchPending(false), 10000);
    return () => clearTimeout(timeout);
  }, [launchPending]);
  // Steam and Paradox's own launcher write into the same user-data directory this
  // window reads. Subscribing in Steam and coming back left the overview showing
  // 398 mods while the directory already had 400 — the number only changed after
  // pressing 刷新资料. Re-read once when the window regains focus, which is exactly
  // the moment the user returns from Steam. It re-uses the existing guarded rescan
  // (debounced by a ticket, no busy lock), so a slow reply cannot overwrite newer
  // data and the UI never blocks.
  useEffect(() => {
    // Only a *return* matters. Tracking blur avoids guessing whether the first
    // focus event belongs to startup, and it means a window that never lost focus
    // never rescans.
    let left = false;
    function onBlur() {
      left = true;
    }
    function onFocus() {
      if (!left) return;
      left = false;
      if (document.hidden || busyRef.current) return;
      rescanRef.current();
    }
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
    };
  }, []);
  function cleanError(error) {
    return (error?.message || "操作失败，请重试。").replace(
      /^Error invoking remote method '[^']+': (Error: )?/,
      "",
    );
  }
  // Roadmap 3, contract 4: one lock per resource instead of one for the whole
  // window, so saving an unrelated page no longer blocks the launch button. The main
  // process still serialises every write; these locks only keep the UI honest.
  async function perform(action, task, success) {
    const keys = keysForAction(action);
    if (isLocked(keys)) return null;
    scanTicket.current++;
    // Every control that saves is rendered with `disabled={busy}`; disabling the
    // focused element drops focus to <body> and nothing puts it back, so a keyboard
    // user has to re-tab after each change. Remember the control and restore it when
    // the interaction settles (restoreFocus refuses if the user has moved on).
    const focusBefore = captureFocus();
    setBusy(action);
    try {
      const result = await runExclusive(keys, task);
      // `success` may be a function when the message depends on the result (an import
      // can land under a different name); a string stays a fixed toast.
      const text = typeof success === "function" ? success(result) : success;
      if (text && result !== null)
        setToast({
          type: "success",
          text,
        });
      return result;
    } catch (error) {
      setToast({
        type: "error",
        text: cleanError(error),
        diagnostic: error?.diagnostic,
      });
      return null;
    } finally {
      setBusy("");
      // React re-enables the control on its own schedule, so retry for a few frames
      // instead of guessing a single delay.
      restoreFocusWhenReady(focusBefore);
    }
  }
  // A settings mutation already returns the authoritative settings. Derived
  // diagnostics (missing files, DLC mismatches, delete checks) come from a full
  // directory scan — around 300 ms on a large library — so run it after the
  // interaction settles instead of holding the whole page busy for it.
  function rescan() {
    const ticket = ++scanTicket.current;
    api
      .getState()
      .then((result) => {
        if (ticket === scanTicket.current) setState(result);
      })
      .catch(() => {});
  }
  rescanRef.current = rescan;
  async function refresh(detect = false) {
    // Round 53: 自动检测 used to show "本地资料已刷新" even when Steam had no game —
    // a success toast for a failed detection. Derive the message from the result instead.
    let outcome = "本地资料已刷新";
    return perform(
      "refresh",
      async () => {
        const result = await (detect ? api.detectGame() : api.getState());
        setState(result);
        setLoadError("");
        clearPendingOrder();
        // An explicit refresh is the only action that re-reads covers: a cover
        // file can be replaced without its descriptor path changing.
        invalidateThumbnails();
        if (detect && !result.game.found)
          outcome =
            result.warnings.find((warning) =>
              /未在 Steam 库中找到游戏/.test(warning),
            ) || "未自动找到游戏，请手动选择安装目录。";
        return result;
      },
      () => outcome,
    );
  }
  // Version instance switch from the launch dock (shell.md 3, item 1).
  async function switchInstance(id) {
    if (!api.switchGameInstance) return null;
    return perform("game-instance", async () => {
      const result = await api.switchGameInstance(id);
      if (result) setState(result);
      clearPendingOrder();
      return result;
    });
  }
  async function chooseDirectory() {
    return perform(
      "choose",
      async () => {
        const result = await api.selectGameDirectory();
        if (result) setState(result);
        return result;
      },
      "游戏目录已更新",
    );
  }
  async function connectSteam() {
    return perform(
      "steam",
      async () => {
        const result = await api.connectSteam();
        if (result) setState((previous) => previous ? { ...previous, steam: result } : previous);
        return result;
      },
      "已连接 Steam",
    );
  }
  // One coalescing writer for load-order changes (see queueOrder). Created once; the
  // writer reads the newest order it was handed, so a burst of presses costs one save.
  useEffect(() => {
    const queue = createOrderQueue(async ({ order, playsetId }) => {
      try {
        const settings = await api.saveSettings({
          playsets: (stateRef.current?.settings.playsets || []).map((item) => {
            if (item.id !== playsetId) return item;
            // A mod removed while this write was queued must not come back: only ids
            // the playset still lists as members survive the previewed order.
            const members = new Set([
              ...(item.modOrder || []),
              ...(item.modIds || []),
            ]);
            const nextOrder = order.filter((key) => members.has(key));
            return {
              ...item,
              modOrder: nextOrder,
              modIds: nextOrder.filter((key) =>
                (item.modIds || []).includes(key),
              ),
            };
          }),
        });
        setState((previous) => ({ ...previous, settings }));
        const pending = pendingOrderRef.current;
        if (pending?.playsetId === playsetId && sameOrder(pending.order, order))
          clearPendingOrder();
      } catch (error) {
        // A failed write leaves the saved order authoritative; the preview must not
        // keep describing an order that was never stored.
        if (pendingOrderRef.current?.playsetId === playsetId)
          clearPendingOrder();
        throw error;
      }
    });
    orderQueueRef.current = queue;
    return () => {
      queue.cancel();
      orderQueueRef.current = null;
    };
  }, [api]);
  // Contract 6.2: what changed since this playset last ran. Recomputed after every
  // settings write, debounced, because it re-reads the playset and its DLC selection.
  const [launchChanges, setLaunchChanges] = useState({ baseline: null });
  const [changesOpen, setChangesOpen] = useState(false);

  // "撤销失败：{原因}" lives above the toast row instead of inside it: the failed
  // record is gone, so there is nothing left to act on.
  const [undoNotice, setUndoNotice] = useState("");
  useEffect(() => {
    if (!undoNotice) return undefined;
    const timer = setTimeout(() => setUndoNotice(""), 6000);
    return () => clearTimeout(timer);
  }, [undoNotice]);

  // Undo scope of the playset in front of the user (contract 5.1). Every save bumps
  // it, which is what makes a toast disappear once anything else wrote to it.
  const playsetScope = () => (active ? "playset:" + active.id : "playsets");

  // Writes a saved snapshot of one playset back. Used by the undo records; it bumps the
  // revision itself so the recorded toast is dropped in the same step.
  async function restorePlayset(snapshot) {
    const current = (await api.getState()).settings;
    const playsets = current.playsets.map((item) =>
      item.id === snapshot.id ? snapshot : item,
    );
    const next = await api.saveSettings({ playsets });
    setState((previous) => ({ ...previous, settings: next }));
    // A restored snapshot is authoritative for both membership and order; a preview
    // left over from an earlier reorder would keep showing the order that was undone.
    clearPendingOrder();
    recordWrite("playset:" + snapshot.id);
    rescan();
  }

  async function persist(patch, message, undo) {
    const scope = undo?.scope || playsetScope();
    const switched =
      Boolean(patch.activePlaysetId) &&
      patch.activePlaysetId !== settings?.activePlaysetId;
    return perform(
      "save",
      async () => {
        const settings = await api.saveSettings(patch);
        setState((previous) => ({
          ...previous,
          settings,
        }));
        // Diagnostics reflect the scanned playset; re-derive them in the
        // background after a repair or switch instead of blocking the click.
        if (patch.activePlaysetId || state.warnings.length) rescan();
        recordWrite(scope);
        // Records about the playset that was in front of the user no longer describe
        // anything the next click can restore.
        if (switched) clearPlaysetRecords();
        if (undo)
          pushUndo({
            label: undo.label,
            scope,
            apply: undo.apply,
          });
        return settings;
      },
      message,
    );
  }
  const settings = state?.settings;
  const active =
    settings?.playsets.find((item) => item.id === settings.activePlaysetId) ||
    settings?.playsets[0];
  const selected = new Set(active?.modIds || []);
  const mods = state?.mods || [];
  // While a reordering write is in flight the optimistic order wins, so consecutive
  // presses build on each other instead of on a stale render. It is only a preview:
  // membership still comes from the saved playset, so a mod removed in the meantime
  // disappears at once instead of waiting for the preview to be dropped.
  const savedOrder = active?.modOrder || active?.modIds || [];
  const modOrder =
    pendingOrder && active?.id === pendingOrder.playsetId
      ? mergeOrder(pendingOrder.order, savedOrder)
      : savedOrder;
  const members = modOrder.map(
    (id) =>
      mods.find((mod) => mod.id === id) || {
        ...(active?.modReferences || []).find((ref) => ref.id === id),
        id,
        name:
          (active?.modReferences || []).find((ref) => ref.id === id)?.name ||
          id,
        available: false,
        tags: [],
        supportedVersion: "",
        source: id.startsWith("workshop:")
          ? "workshop"
          : id.startsWith("pdx:")
            ? "pdx"
            : "local",
        compatibility: "unknown",
        dependencies: [],
        missingDependencies: [],
      },
  );
  const enabled = members.filter(
    (mod) => selected.has(mod.id) && mod.available,
  );
  const missing = [...selected].filter(
    (id) => !mods.some((mod) => mod.id === id && mod.available),
  );
  const isBusy = Boolean(busy);
  busyRef.current = isBusy;
  const canLaunch =
    state?.game.found &&
    !missing.length &&
    !isBusy &&
    !launchPending &&
    !state?.launchStatus?.running &&
    !state?.launchBlockedReason;
  const pageTitle = nav.find((item) => item.id === page)?.label;
  // A disabled 启动游戏 cannot say why on its own: a button with `disabled` gets
  // no tooltip and no focus in most browsers, so the dock states the reason itself.
  // The shell banner only carries warnings that do not block launching.
  const launchBlocker = (() => {
    if (!state) return "";
    if (state.launchBlockedReason) return message(state.launchBlockedReason);
    if (!state.game?.found) return t("请先选择包含 hoi4.exe 的游戏目录");
    if (missing.length)
      return t("{0} 个已启用模组文件缺失", { 0: missing.length });
    if (state.launchStatus?.running) return t("游戏正在运行中");
    if (isBusy || launchPending) return t("请等待当前操作完成");
    return "";
  })();
  // Which page fixes a blocked launch (shell.md 3.1). Derived here so the dock does
  // not have to parse a localized sentence.
  const launchBlockerKind = !state
    ? ""
    : state.launchBlockedReason
      ? /DLC/.test(state.launchBlockedReason)
        ? "dlc"
        : /二改|Paradox 模组版本/.test(state.launchBlockedReason)
          ? "projects"
          : "backend"
      : !state.game?.found
        ? "game-dir"
        : missing.length
          ? "missing-mods"
          : "";
  // The exit code of the last launch, once it is no longer running. Shown next to
  // the launch button: before this, a game that died right after starting left the
  // window looking exactly like it did before the click.
  const exitFailure = state?.launchStatus?.running
    ? null
    : launchFailure(state?.launchStatus?.lastExitCode);
  function updateMods(modIds, undoLabel) {
    const snapshot = undoLabel ? structuredClone(active) : null;
    return persist(
      {
        playsets: settings.playsets.map((item) =>
          item.id === active.id
            ? {
                ...item,
                modIds,
              }
            : item,
        ),
      },
      undefined,
      undoLabel
        ? {
            label: undoLabel,
            apply: () => restorePlayset(snapshot),
          }
        : undefined,
    );
  }
  // Applying a computed order writes the whole member order at once: the suggested
  // order reorders played members, not just the enabled subset.
  // DLC selection lives on the playset; the bulk switches report a count and can be
  // undone like every other playset write (mods-safety 2).
  function setDlcDisabled(ids, undoLabel, clearUnmapped = false) {
    const snapshot = structuredClone(active);
    return persist(
      {
        playsets: settings.playsets.map((item) =>
          item.id === active.id
            ? {
                ...item,
                disabledDlcIds: [...new Set(ids)],
                ...(clearUnmapped ? { unmappedDlcIds: [] } : {}),
              }
            : item,
        ),
      },
      undoLabel,
      undoLabel
        ? { label: undoLabel, apply: () => restorePlayset(snapshot) }
        : undefined,
    );
  }

  function applyMemberOrder(orderIds, undoLabel) {
    const snapshot = structuredClone(active);
    return persist(
      {
        playsets: settings.playsets.map((item) =>
          item.id === active.id
            ? {
                ...item,
                modOrder: orderIds,
                modIds: orderIds.filter((id) => selected.has(id)),
              }
            : item,
        ),
      },
      undoLabel,
      undoLabel
        ? { label: undoLabel, apply: () => restorePlayset(snapshot) }
        : undefined,
    );
  }

  function addMembers(ids) {
    const additions = ids.filter((id) => !modOrder.includes(id));
    if (!additions.length) return;
    const snapshot = structuredClone(active);
    return persist(
      {
        playsets: settings.playsets.map((item) =>
          item.id === active.id
            ? {
                ...item,
                modOrder: [...modOrder, ...additions],
                modIds: [...item.modIds, ...additions],
              }
            : item,
        ),
      },
      t("已加入 {0} 个模组", { 0: additions.length }),
      {
        label: t("已加入 {0} 个模组", { 0: additions.length }),
        apply: () => restorePlayset(snapshot),
      },
    );
  }
  function toggleMod(id) {
    return updateMods(
      selected.has(id)
        ? active.modIds.filter((item) => item !== id)
        : [...active.modIds, id],
    );
  }
  // The newest order the user is building: the optimistic preview while one is
  // pending, otherwise the saved order. Either way the saved playset decides which
  // ids are still members.
  function newestOrder() {
    const pending = pendingOrderRef.current;
    return pending && active?.id === pending.playsetId
      ? mergeOrder(pending.order, savedOrder)
      : modOrder;
  }
  // The preview stops being useful once the write that carries it lands (or fails):
  // keeping it made the next removal look like it had not happened until a restart.
  function clearPendingOrder() {
    pendingOrderRef.current = null;
    setPendingOrder(null);
  }
  // Reordering is the one editing gesture people repeat, and a 398-member playset
  // makes the repeat long: hundreds of presses to walk a mod to the top. Measured in
  // round 30, 20 rapid ↑ presses applied only 5 (gap 120 ms) or 14 (gap 400 ms) of
  // them, silently: a press during an in-flight save was dropped by perform()'s lock,
  // and the handler's captured `position` made two presses in one tick compute the
  // same target.
  //
  // The order now moves optimistically while a write is in flight, so every press sees
  // the newest order, and consecutive presses coalesce into one save.
  function queueOrder(order) {
    const queue = orderQueueRef.current;
    if (!queue) {
      // No queue yet (first render before the effect runs): fall back to a plain save
      // so the gesture still works.
      return persist({
        playsets: settings.playsets.map((item) =>
          item.id === active.id
            ? {
                ...item,
                modOrder: order,
                modIds: order.filter((key) => selected.has(key)),
              }
            : item,
        ),
      });
    }
    const next = { playsetId: active.id, order };
    pendingOrderRef.current = next;
    setPendingOrder(next);
    queue.enqueue({ order, playsetId: active.id });
    return undefined;
  }
  function moveMemberBy(id, delta) {
    const base = newestOrder();
    const next = moveBy(base, id, delta);
    if (sameOrder(next, base)) return undefined;
    return queueOrder(next);
  }
  function moveMemberTo(id, index, undoLabel) {
    const base = newestOrder();
    const next = moveTo(base, id, index);
    if (sameOrder(next, base)) return undefined;
    // A move that came from a dependency card is a named operation: it reports itself
    // and can be undone (mods-safety 2). Dragging and the arrows stay record-free.
    if (undoLabel) {
      const snapshot = structuredClone(active);
      return persist(
        {
          playsets: settings.playsets.map((item) =>
            item.id === active.id
              ? {
                  ...item,
                  modOrder: next,
                  modIds: next.filter((key) => selected.has(key)),
                }
              : item,
          ),
        },
        undoLabel,
        { label: undoLabel, apply: () => restorePlayset(snapshot) },
      );
    }
    return queueOrder(next);
  }
  // Drag and drop lands next to the row under the pointer, on the half the pointer is
  // in. The main page passes the target id, not an index, so a played member being
  // moved cannot disagree with the order the list is showing.
  function moveMemberRelative(id, targetId, after) {
    const base = newestOrder();
    const index = dropIndex(base, id, targetId, after);
    if (index < 0) return undefined;
    return queueOrder(moveTo(base, id, index));
  }
  function removeMember(id) {
    const snapshot = structuredClone(active);
    const removed = mods.find((mod) => mod.id === id);
    const label = t("已从播放集移除 {0}", { 0: removed?.name || id });
    return persist(
      {
        playsets: settings.playsets.map((item) =>
          item.id === active.id
            ? {
                ...item,
                modOrder: modOrder.filter((key) => key !== id),
                modIds: item.modIds.filter((key) => key !== id),
                modReferences: (item.modReferences || []).filter(
                  (ref) => ref.id !== id,
                ),
              }
            : item,
        ),
      },
      label,
      { label, apply: () => restorePlayset(snapshot) },
    );
  }
  function removeMissingMembers() {
    return persist({
      playsets: settings.playsets.map((item) =>
        item.id === active.id
          ? {
              ...item,
              modOrder: modOrder.filter((id) => !missing.includes(id)),
              modIds: item.modIds.filter((id) => !missing.includes(id)),
              modReferences: (item.modReferences || []).filter(
                (ref) => !missing.includes(ref.id),
              ),
            }
          : item,
      ),
    });
  }
  function openModal(type) {
    // 复制当前播放集 used to prefill the dialog with the same name, so pressing
    // 创建播放集 straight away produced two identically named playsets (measured in
    // round 42). Propose a free name instead; the user can still type anything.
    setName(
      type === "copy"
        ? uniquePlaysetName(active.name, settings.playsets)
        : type === "rename"
          ? active.name
          : "",
    );
    setCopyMods(type === "copy");
    setModal(type);
  }
  // A playset is identified by its name in the dropdown, the overview card and the
  // launch summary, so two identical names make them indistinguishable. Renaming to an
  // existing name is refused in the dialog rather than silently saved.
  const nameTaken =
    (modal === "rename" || modal === "create" || modal === "copy") &&
    duplicatePlaysetName(
      name,
      settings.playsets,
      modal === "rename" ? active.id : null,
    );
  // The delete dialog has to name the playset that becomes active. It is always the
  // first remaining one, computed here so the dialog and the write cannot disagree.
  const deletingActive =
    modal === "delete" &&
    settings.playsets.some((item) => item.id === active.id);
  const deleteNext = deletingActive
    ? deleteOutcome({ playsets: settings.playsets, activeId: active.id }).next
    : null;
  async function submitPlayset(event) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    if (
      duplicatePlaysetName(
        trimmed,
        settings.playsets,
        modal === "rename" ? active.id : null,
      )
    ) {
      setName(trimmed);
      return;
    }
    let result;
    if (modal === "rename") {
      result = await persist(
        {
          playsets: settings.playsets.map((item) =>
            item.id === active.id
              ? {
                  ...item,
                  name: trimmed,
                }
              : item,
          ),
        },
        "播放集名称已更新",
      );
    } else {
      const id = `playset-${crypto.randomUUID()}`;
      result = await persist(
        {
          playsets: [
            ...settings.playsets,
            {
              id,
              name: trimmed,
              modIds: copyMods ? [...active.modIds] : [],
              modOrder: copyMods ? [...modOrder] : [],
              modReferences: copyMods ? [...(active.modReferences || [])] : [],
              disabledDlcIds: copyMods ? active.disabledDlcIds : null,
              unmappedDlcIds: copyMods
                ? [...(active.unmappedDlcIds || [])]
                : [],
            },
          ],
          activePlaysetId: id,
        },
        "新播放集已创建",
      );
    }
    if (result) setModal(null);
  }
  async function deletePlayset() {
    // Deleting the playset in use silently changed what the next launch would load
    // (measured in round 43: 自用 with 3 mods became 原版 with 0), so the successor is
    // named in the dialog and in the toast instead of being switched in behind the
    // user's back.
    const outcome = deleteOutcome({
      playsets: settings.playsets,
      activeId: active.id,
    });
    if (!outcome.canDelete) return;
    const deleted = structuredClone(active);
    const at = settings.playsets.findIndex((item) => item.id === active.id);
    const previousActive = settings.activePlaysetId;
    const result = await persist(
      {
        playsets: settings.playsets.filter((item) => item.id !== active.id),
        activePlaysetId: outcome.next.id,
      },
      `${t("播放集已删除，当前使用「{0}」", { 0: builtInLabel(outcome.next.name, outcome.next.id, t) })}`,
      {
        scope: "playsets",
        label: t("已删除播放集「{0}」", { 0: deleted.name }),
        apply: async () => {
          const current = (await api.getState()).settings;
          const playsets = [...current.playsets];
          playsets.splice(Math.min(at, playsets.length), 0, deleted);
          const next = await api.saveSettings({
            playsets,
            activePlaysetId: previousActive || deleted.id,
          });
          setState((previous) => ({ ...previous, settings: next }));
          recordWrite("playsets");
          rescan();
        },
      },
    );
    if (result) setModal(null);
  }
  // Contract 6.2/5.3: restoring is a normal playset write, so it can be undone like
  // any other one. Mods that are no longer installed were already dropped and named.
  async function restorePlaysetBaseline() {
    const restore = launchChanges?.restore;
    if (!restore || !active) return;
    const snapshot = structuredClone(active);
    const label = restore.skippedNames.length
      ? t("已还原到上次启动时的播放集（{0} 个模组已不在库中）", {
          0: restore.skippedNames.length,
        })
      : t("已还原到上次启动时的播放集");
    setChangesOpen(false);
    await persist(
      {
        playsets: settings.playsets.map((item) =>
          item.id === active.id
            ? {
                ...item,
                modOrder: restore.modOrder,
                modIds: restore.modIds,
                disabledDlcIds: restore.disabledDlcIds,
              }
            : item,
        ),
      },
      label,
      { label, apply: () => restorePlayset(snapshot) },
    );
  }

  // Contract 7.3: continuing a campaign switches playsets. That switch is a normal,
  // undoable action, so it gets one record and one toast like every other switch.
  async function notePreparedContinue(prepared) {
    if (!prepared?.playsetId || !prepared.created) return;
    const next = (await api.getState()).settings;
    const playset = next.playsets.find(
      (item) => item.id === prepared.playsetId,
    );
    if (!playset) return;
    const label = t("已切换到「{0}」", { 0: playset.name });
    syncActivePlayset(next.activePlaysetId);
    pushUndo({
      label,
      scope: "playsets",
      apply: async () => {
        await api.saveSettings({ activePlaysetId: prepared.previousPlaysetId });
        setState(await api.getState());
      },
    });
  }

  async function launch(request = {}) {
    if (request.resume && api.reviewContinueCampaign) {
      const checked = await perform("campaign-review", async () => ({
        review: await api.reviewContinueCampaign(),
      }));
      if (!checked) return;
      if (checked.review) {
        setCampaignReview(checked.review);
        return;
      }
    }
    await perform(
      "launch",
      async () => {
        const result = await api.launchGame(request);
        setCampaignReview(null);
        setLaunchPending(true);
        setState(await api.getState());
        return result;
      },
      "启动请求已发送，游戏窗口即将打开。",
    );
  }
  // One bag keeps this file a pure composition while the pages are still the
  // pre-refactor markup. P2/P3 replace it with explicit props per page.
  useEffect(() => {
    if (!api.getLaunchChanges) return undefined;
    let alive = true;
    const timer = setTimeout(() => {
      api
        .getLaunchChanges()
        .then((value) => {
          if (alive) setLaunchChanges(value || { baseline: null });
        })
        .catch(() => {});
    }, 300);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [state?.settings, state?.mods, api]);

  // Ctrl+Enter launches, Ctrl+P opens the dock's playset picker, Alt+1…8 switch pages
  // (command-palette.md 5). Ctrl+K and Ctrl+Z have their own installers.
  function openDockPlayset() {
    const select = document.querySelector(
      '.dock__select[data-dock-select="playset"]',
    );
    if (!select) return false;
    select.focus?.();
    try {
      if (typeof select.showPicker === "function") {
        select.showPicker();
        return true;
      }
    } catch {
      /* Some Chromium builds need a user gesture; focusing is the documented fallback. */
    }
    return true;
  }
  useEffect(
    () =>
      installGlobalShortcuts({
        onLaunch: () => {
          if (canLaunch && !stateRef.current?.launchStatus?.running) launch();
        },
        onPlayset: openDockPlayset,
        onPage: (index) => {
          const item = nav[index];
          if (item) setPage(item.id);
        },
      }),
    [canLaunch, launch],
  );

  const app = {
    state,
    api,
    selectGameDirectory: chooseDirectory,
    connectSteam,
    paletteOpen,
    openPalette: () => setPaletteOpen(true),
    // Command palette actions call the same helpers the UI uses (contract 11.2).
    undo: async () => {
      const result = await undoLatest();
      if (!result.ok)
        setUndoNotice(
          result.reason === "empty"
            ? t("没有可以撤销的操作")
            : `${t("撤销失败：{0}", { 0: result.reason })}`,
        );
    },
    switchPlayset: (id) =>
      persist({ activePlaysetId: id }, t("已切换模组播放集")),
    refreshSteam: async () => {
      const next = await api.getSteamState?.();
      if (next) setState((current) => ({ ...current, steam: next }));
    },
    saveSettings: (patch) => persist(patch),
    closePalette: () => setPaletteOpen(false),
    openDockPlayset,
    triage,
    triageRound,
    triageRoundMods,
    active,
    applyMemberOrder,
    changesOpen,
    launchChanges,
    restorePlaysetBaseline,
    notePreparedContinue,
    setDlcDisabled,
    setChangesOpen,
    setUndoNotice,
    undoNotice,
    addMembers,
    authoring,
    busy,
    busyRef,
    campaignReview,
    canLaunch,
    chooseDirectory,
    cleanError,
    copyMods,
    coverageReport,
    deleteNext,
    deletePlayset,
    deletingActive,
    depsOpen,
    detailMod,
    enabled,
    exitFailure,
    isBusy,
    launch,
    launchBlocker,
    launchBlockerKind,
    launchPending,
    loadError,
    locale,
    members,
    message,
    missing,
    modContext,
    pageActions,
    setPageActions,
    modOrder,
    modal,
    mods,
    moveMemberBy,
    moveMemberTo,
    moveMemberRelative,
    name,
    nameTaken,
    onlineSource,
    openModal,
    openPage,
    orderQueueRef,
    pageParams,
    page,
    pageTitle,
    pendingOrder,
    pendingOrderRef,
    perform,
    persist,
    projectCreation,
    publishing,
    queueOrder,
    refresh,
    removeMember,
    removeMissingMembers,
    rescan,
    rescanRef,
    savedOrder,
    scanTicket,
    selected,
    setAuthoring,
    setBusy,
    setCampaignReview,
    setCopyMods,
    setCoverageReport,
    setDepsOpen,
    setDetailMod,
    setLanguage,
    setLaunchPending,
    setLoadError,
    setModContext,
    setModal,
    setName,
    setOnlineSource,
    setPage,
    setPendingOrder,
    setProjectCreation,
    setPublishing,
    setState,
    setToast,
    settings,
    state,
    stateRef,
    submitPlayset,
    switchInstance,
    t,
    toast,
    toggleMod,
    updateMods,
  };

  // Contract 13.1: the jump-list task "检查创意工坊更新" only navigates here with
  // `refreshSteam`; consume it once with the same refresh the command palette uses,
  // then clear the flag so revisiting the page does not refresh again.
  useEffect(() => {
    const taken = takeSteamRefresh(pageParams);
    if (!taken) return;
    app.refreshSteam();
    setPageParams(taken.params);
  }, [pageParams]);

  return (
    <AppShell app={app} actions={pageActions}>
      {page === "home" && <HomePage app={app} />}

      {page === "mods" && <ModsPage app={app} />}

      {page === "projects" && <ProjectsPage app={app} />}
      {page === "campaigns" && <CampaignsPage app={app} />}
      {page === "triage" && <TriagePage app={app} />}
      {page === "onboarding" && <OnboardingPage app={app} />}
      {page === "dlc" && <DlcPage app={app} />}
      {page === "discover" && <DiscoverPage app={app} />}
      {page === "performance" && <PerformancePage app={app} />}
      {page === "settings" && <SettingsPage app={app} />}
    </AppShell>
  );
}
