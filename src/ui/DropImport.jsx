import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  FileText,
  Folder,
  Info,
  Layers3,
  TriangleAlert,
  Upload,
  X,
} from "lucide-react";
import { useI18n } from "../i18n.jsx";
import { api } from "../app/env.js";
import { recordWrite, pushUndo } from "../app/undo.js";
import { placeImportedMod } from "../features/drop/placement.mjs";
import Dialog from "./Dialog.jsx";
import "./drop-import.css";

// Drag a file in (docs/ui-refactor/features/drop-import.md). Nothing is written before
// the confirm dialog: inspection returns a token and the main process re-checks the
// file when the token is redeemed.

const KIND_OF = (types = []) => {
  if (types.includes("application/zip") || types.includes("application/x-zip-compressed"))
    return "zip";
  if (types.includes("application/json")) return "json";
  return null;
};

const ROWS = [
  ["zip", "ZIP 压缩包或模组文件夹", "本地项目"],
  ["json", "播放集 JSON", "新播放集"],
  ["save", ".hoi4 存档", "战役档案"],
];

const size = (value) => {
  if (!Number.isFinite(value) || value <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let amount = value;
  let unit = 0;
  while (amount >= 1024 && unit < units.length - 1) {
    amount /= 1024;
    unit += 1;
  }
  return amount.toFixed(unit ? 1 : 0) + " " + units[unit];
};

export default function DropImport({ app }) {
  const { t } = useI18n();
  const [dragging, setDragging] = useState(false);
  const [hint, setHint] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [inspection, setInspection] = useState(null);
  const [name, setName] = useState("");
  const [options, setOptions] = useState({});
  const depth = useRef(0);
  const inspectSeq = useRef(0);
  const blocked = Boolean(
    app.modal || app.campaignReview || app.changesOpen || app.paletteOpen,
  );

  useEffect(() => {
    if (blocked) return undefined;
    const onEnter = (event) => {
      if (!event.dataTransfer?.types?.includes("Files")) return;
      event.preventDefault();
      depth.current += 1;
      setDragging(true);
      const files = event.dataTransfer.files?.length || 0;
      // `types` only carries "Files" for a file drag; the MIME type lives on the item.
      const itemType = event.dataTransfer.items?.[0]?.type || "";
      setHint({
        kind: files > 1 ? "multi" : KIND_OF([itemType, ...event.dataTransfer.types]),
      });
    };
    const onOver = (event) => {
      if (!event.dataTransfer?.types?.includes("Files")) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    };
    const onLeave = (event) => {
      if (!event.dataTransfer?.types?.includes("Files")) return;
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setDragging(false);
    };
    const onDrop = async (event) => {
      if (!event.dataTransfer?.types?.includes("Files")) return;
      event.preventDefault();
      depth.current = 0;
      setDragging(false);
      const files = [...(event.dataTransfer.files || [])];
      if (files.length !== 1) {
        setError(t("一次只能拖入一个文件。"));
        return;
      }
      const path = api.getDroppedFilePath?.(files[0]) || "";
      const request = ++inspectSeq.current;
      setBusy(t("正在识别 {0}…", { 0: files[0].name }));
      setError("");
      try {
        const result = await api.inspectDrop(path);
        // Closing the loading dialog or starting a newer drag invalidates this reply.
        if (request !== inspectSeq.current) return;
        setInspection(result);
        setOptions({
          addToPlayset: true,
          switchTo: true,
        });
        setName(
          result.project?.name ||
            result.playset?.name ||
            (result.save?.header?.player
              ? result.save.header.player
              : files[0].name.replace(/\.[^.]+$/, "")),
        );
      } catch (failure) {
        if (request !== inspectSeq.current) return;
        setError(
          String(failure?.message || "").includes("不能导入")
            ? t("不能导入这种文件。可以拖入模组 ZIP 或文件夹、播放集 JSON、.hoi4 存档。")
            : failure.message,
        );
      } finally {
        if (request === inspectSeq.current) setBusy("");
      }
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [blocked, t]);

  const close = () => {
    setInspection(null);
    setError("");
  };

  const cancelInspection = () => {
    inspectSeq.current += 1;
    setBusy("");
  };

  const rowsFor = () => {
    if (!inspection) return [];
    if (inspection.kind === "project") {
      const project = inspection.project || {};
      const rows = [
        {
          state: project.limitError || project.unsafeError ? "bad" : "ok",
          label: t("识别为"),
          text: project.unsafeError
            ? t("压缩包包含链接、加密文件或不支持的条目")
            : project.limitError
              ? t(project.limitError)
              : project.insideDirectory
                ? t("模组文件夹，包含 descriptor.mod")
                : t("模组压缩包，包含 descriptor.mod"),
        },
      ];
      if (!project.limitError && !project.unsafeError) {
        rows.push({
          state:
            project.supportedVersion &&
            project.gameVersion &&
            project.supportedVersion !== project.gameVersion
              ? "warn"
              : "ok",
          label: t("支持版本"),
          text: project.supportedVersion
            ? project.supportedVersion === project.gameVersion
              ? t("{0}，和游戏版本一致", { 0: project.supportedVersion })
              : t("{0}，游戏是 {1}", {
                  0: project.supportedVersion,
                  1: project.gameVersion,
                })
            : t("未声明支持版本"),
        });
        if (project.references?.length)
          rows.push({
            state: "info",
            label: t("加载顺序参考"),
            text: project.references
              .map((item) =>
                item.inLibrary
                  ? t("{0}，已在模组库", { 0: item.name })
                  : t("{0}，模组库里没有", { 0: item.name }),
              )
              .join(t("、")),
          });
        rows.push({
          state: project.replacePaths?.length ? "warn" : "ok",
          label: t("内容"),
          text: project.replacePaths?.length
            ? t("{0} 个文件，会替换 {1}", {
                0: project.fileCount,
                1: project.replacePaths.join("、"),
              })
            : t("{0} 个文件，主要在 {1}，不替换其他目录", {
                0: project.fileCount,
                1: project.topDirectory || "/",
              }),
        });
      }
      return rows;
    }
    if (inspection.kind === "playset") {
      const playset = inspection.playset || {};
      return [
        {
          state: playset.format ? "ok" : "bad",
          label: t("识别为"),
          text: playset.format
            ? playset.format === "official"
              ? t("官方启动器导出的播放集")
              : t("IRONCLAD 导出的播放集")
            : t("不是能识别的播放集文件"),
        },
        {
          state: playset.mods?.missing?.length ? "warn" : "ok",
          label: t("模组"),
          text: playset.mods?.missing?.length
            ? t("{0} 个：{1} 个已安装，{2} 个还没订阅", {
                0: playset.mods.total,
                1: playset.mods.installed,
                2: playset.mods.missing.length,
              })
            : t("{0} 个，都已安装", { 0: playset.mods?.total || 0 }),
        },
        ...(playset.mods?.missing?.length
          ? [
              {
                state: "warn",
                label: t("还没订阅"),
                text: playset.mods.missing.map((item) => item.name).join("、"),
              },
            ]
          : []),
      ];
    }
    const save = inspection.save || {};
    return [
      {
        state: save.header ? "ok" : "info",
        label: t("识别为"),
        text: save.header
          ? t("存档 · {0} · 游戏内 {1}", {
              0: save.header.player || "",
              1: save.header.date || "",
            })
          : t("存档（读不到存档里的国家和日期）"),
      },
      {
        state: "info",
        label: t("游戏版本"),
        text: save.header?.version || t("未识别"),
      },
      ...(save.existingCampaign
        ? [
            {
              state: "bad",
              label: t("战役档案"),
              text: t("已经有战役档案“{0}”", {
                0: save.existingCampaign.name,
              }),
            },
          ]
        : []),
    ];
  };

  const title = () => {
    if (!inspection) return "";
    if (inspection.kind === "project") return t("导入本地项目");
    if (inspection.kind === "playset") return t("导入播放集");
    return t("绑定到战役档案");
  };

  const commit = async () => {
    setBusy(t("正在导入…"));
    try {
      const beforeActive = app.settings?.activePlaysetId || null;
      const beforePlayset = app.active ? structuredClone(app.active) : null;
      const result = await api.commitDrop({
        token: inspection.token,
        name: name.trim(),
        options,
      });
      close();
      let text =
        inspection.kind === "project"
          ? t("已导入本地项目“{0}”", { 0: name.trim() })
          : inspection.kind === "playset"
            ? t("已导入播放集“{0}”", { 0: name.trim() })
            : t("已绑定到战役档案：{0}", { 0: name.trim() });
      let link = null;
      let undo = null;
      let added = false;
      let scope = null;
      if (inspection.kind === "project") {
        // Contract 12.3/5.3: the renderer adds and enables the project; the main
        // process only created it. insertAfter came from the declared references.
        if (
          options.addToPlayset !== false &&
          beforePlayset &&
          result.modId
        ) {
          try {
            const next = placeImportedMod(
              beforePlayset,
              result.modId,
              inspection.project?.insertAfter?.modId,
            );
            const settings = await api.saveSettings({
              playsets: (app.settings?.playsets || []).map((playset) =>
                playset.id === next.id ? next : playset,
              ),
            });
            app.setState?.((previous) =>
              previous ? { ...previous, settings } : previous,
            );
            added = true;
            text += t("，并加入了“{0}”", { 0: beforePlayset.name });
          } catch (failure) {
            setError(failure.message);
          }
        }
        link = {
          label: t("查看"),
          run: () => app.openPage?.("mods", { focusModId: result.modId }),
        };
        undo = async () => {
          if (added) {
            const latest = (await api.getState()).settings;
            await api.saveSettings({
              playsets: latest.playsets.map((playset) =>
                playset.id === beforePlayset.id ? beforePlayset : playset,
              ),
            });
            recordWrite("playset:" + beforePlayset.id);
          }
          await api.undoDrop(result.undoToken);
          const state = await api.getState();
          app.setState?.(state);
        };
        scope = added
          ? "playset:" + beforePlayset.id
          : "project:" + (result.projectId || "");
      } else if (inspection.kind === "playset") {
        const importedId = result.playsetId;
        const target =
          options.switchTo === false && beforeActive
            ? beforeActive
            : importedId;
        if (
          target &&
          (options.switchTo === false ||
            target !== app.settings?.activePlaysetId)
        ) {
          // service.importPlayset always activates the new playset; switchTo:false
          // restores the previous one. Either way the UI follows the saved value.
          const settings = await api.saveSettings({ activePlaysetId: target });
          app.setState?.((previous) =>
            previous ? { ...previous, settings } : previous,
          );
        }
        const missing = inspection.playset?.mods?.missing?.length || 0;
        if (missing)
          text += t("，{0} 个模组等待订阅", { 0: missing });
        link = missing
          ? {
              label: t("去订阅"),
              run: async () => {
                if (
                  result.playsetId &&
                  app.settings?.activePlaysetId !== result.playsetId
                )
                  await app.switchPlayset?.(result.playsetId);
                app.openPage?.("discover", { panel: "missing" });
              },
            }
          : {
              label: t("查看"),
              run: () => app.openPage?.("mods"),
            };
        undo = async () => {
          if (beforeActive) {
            const settings = await api.saveSettings({
              activePlaysetId: beforeActive,
            });
            app.setState?.((previous) =>
              previous ? { ...previous, settings } : previous,
            );
          }
          await api.undoDrop(result.undoToken);
          const state = await api.getState();
          app.setState?.(state);
        };
        scope = "playsets";
      } else {
        link = {
          label: t("查看"),
          run: () =>
            app.openPage?.("campaigns", { campaignId: result.campaignId }),
        };
        undo = async () => {
          await api.undoDrop(result.undoToken);
          const state = await api.getState();
          app.setState?.(state);
        };
        scope = "campaign:" + (result.campaignId || "");
      }
      recordWrite(scope);
      pushUndo({ label: text, scope, apply: undo, link });
      app.refresh?.();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy("");
    }
  };

  const bad = rowsFor().some((row) => row.state === "bad");
  const sub = inspection
    ? t("{0} · {1}", {
        0: inspection.file.name,
        1: size(inspection.file.size),
      })
    : "";

  return (
    <>
      {dragging ? (
        <div className="drop-overlay">
          <div
            className="drop-overlay__frame"
            role="button"
            tabIndex={-1}
            aria-label={
              hint?.name ? t("松开以导入 {0}", { 0: hint.name }) : t("松开以导入")
            }
          >
            <span className="drop-overlay__icon">
              <Upload aria-hidden="true" size={28} />
            </span>
            <div className="drop-overlay__text">
              <h2>{t("松开即可导入")}</h2>
              <p>
                {hint?.kind === "multi"
                  ? t("一次只能拖入一个文件")
                  : hint?.kind === "zip"
                    ? t("识别到 ZIP 压缩包，将导入为本地项目")
                    : hint?.kind === "json"
                      ? t("识别到播放集 JSON，将导入为新播放集")
                      : t("松开后识别文件类型")}
              </p>
            </div>
            <ul className="drop-overlay__rows">
              {ROWS.map(([kind, left, right]) => (
                <li
                  key={kind}
                  className={hint?.kind === kind ? "is-on" : ""}
                >
                  <span>{t(left)}</span>
                  <ArrowRight aria-hidden="true" size={14} />
                  <span>{t(right)}</span>
                </li>
              ))}
            </ul>
            <p className="drop-overlay__note">
              {t("任何页面都能拖入。松开后先识别和检查，确认了才会写入。")}
            </p>
          </div>
        </div>
      ) : null}

      {busy && !inspection ? (
        <Dialog title={busy} onClose={cancelInspection}>
          <p className="drop-note">{t("正在识别…")}</p>
        </Dialog>
      ) : null}

      {inspection ? (
        <Dialog title={title()} onClose={close} busy={Boolean(busy)}>
          <div className="drop-dialog">
            <div className="drop-dialog__head">
              <span className="drop-dialog__icon">
                {inspection.kind === "playset" ? (
                  <Layers3 aria-hidden="true" size={18} />
                ) : inspection.kind === "project" ? (
                  <Folder aria-hidden="true" size={18} />
                ) : (
                  <FileText aria-hidden="true" size={18} />
                )}
              </span>
              <div>
                <h2>{title()}</h2>
                <p className="drop-note">{sub}</p>
              </div>
            </div>
            <ul className="drop-checks">
              {rowsFor().map((row, index) => (
                <li key={index} className={"is-" + row.state}>
                  <span className="drop-checks__icon">
                    {row.state === "ok" ? (
                      <Check aria-hidden="true" size={14} />
                    ) : row.state === "warn" ? (
                      <TriangleAlert aria-hidden="true" size={14} />
                    ) : row.state === "bad" ? (
                      <X aria-hidden="true" size={14} />
                    ) : (
                      <Info aria-hidden="true" size={14} />
                    )}
                  </span>
                  <span className="drop-checks__label">{row.label}</span>
                  <span className="drop-checks__text">{row.text}</span>
                </li>
              ))}
            </ul>
            <label className="drop-field">
              <span>
                {inspection.kind === "project"
                  ? t("项目名称")
                  : inspection.kind === "playset"
                    ? t("播放集名称")
                    : t("战役名称")}
              </span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                aria-label={
                  inspection.kind === "project"
                    ? t("项目名称")
                    : inspection.kind === "playset"
                      ? t("播放集名称")
                      : t("战役名称")
                }
              />
              {!name.trim() ? (
                <em className="drop-error">{t("名称不能为空。")}</em>
              ) : null}
            </label>
            {inspection.kind === "playset" ? (
              <label className="drop-choice">
                <input
                  type="checkbox"
                  checked={options.switchTo !== false}
                  onChange={(event) =>
                    setOptions((current) => ({
                      ...current,
                      switchTo: event.target.checked,
                    }))
                  }
                />
                {t("导入后切换到这个播放集")}
              </label>
            ) : inspection.kind === "project" ? (
              <label className="drop-choice">
                <input
                  type="checkbox"
                  checked={options.addToPlayset !== false}
                  onChange={(event) =>
                    setOptions((current) => ({
                      ...current,
                      addToPlayset: event.target.checked,
                    }))
                  }
                />
                {inspection.project?.insertAfter
                  ? t("导入后加入“{0}”，排在 {1} 之后", {
                      0: app.active?.name || "",
                      1: inspection.project.insertAfter.name,
                    })
                  : t("导入后加入“{0}”", { 0: app.active?.name || "" })}
              </label>
            ) : inspection.save?.insideSaveGames ? null : (
              <p className="drop-note">
                {t("会先复制到当前版本的存档目录 save games，原文件不动。")}
                {inspection.save?.renamedTo
                  ? " " +
                    t("save games 里已有同名存档，复制后改名为 {0}。", {
                      0: inspection.save.renamedTo,
                    })
                  : null}
              </p>
            )}
            {error ? <p className="drop-error">{error}</p> : null}
            <div className="drop-actions">
              <button type="button" className="ui-btn" onClick={close}>
                {t("取消")}
              </button>
              <button
                type="button"
                className="ui-btn ui-btn--gold"
                disabled={
                  Boolean(busy) ||
                  (bad && !inspection.save?.existingCampaign) ||
                  !name.trim()
                }
                onClick={() => {
                  if (inspection.save?.existingCampaign) {
                    const campaignId = inspection.save.existingCampaign.id;
                    close();
                    app.openPage?.("campaigns", { campaignId });
                    return;
                  }
                  commit();
                }}
              >
                {busy
                  ? t("正在导入…")
                  : inspection.save?.existingCampaign
                    ? t("打开战役档案")
                    : title()}
              </button>
            </div>
          </div>
        </Dialog>
      ) : null}

      {error && !inspection ? (
        <p className="drop-banner" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}
