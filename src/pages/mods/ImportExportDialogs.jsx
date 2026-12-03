import React, { useEffect, useRef, useState } from "react";
import { Copy, Download, FileJson } from "lucide-react";
import { useI18n } from "../../i18n.jsx";

// 导入 / 导出 for the mod library page (pages/mods.md 2.1, playset transfer).
// These dialogs used to live inside ParityPanels.PlaysetTransfer's own toolbar; the
// new title row only has one 导入 / 导出 menu, so the menu drives these dialogs and
// the toolbar itself is gone.
//
// A dialog is only mounted once its data is ready: an export dialog that shows an
// empty textarea for one frame is a dialog the user can copy from and get nothing.
export default function ImportExportDialogs({
  mode,
  onClose,
  active,
  bridge,
  perform,
  onState,
  Dialog,
}) {
  const { t, message } = useI18n();
  const [official, setOfficial] = useState(null);
  const [selection, setSelection] = useState([]);
  const [json, setJson] = useState("");
  const [exportData, setExportData] = useState(null);
  const [importError, setImportError] = useState("");
  const jsonRef = useRef(null);
  // `perform` and `active` get a new identity on every parent render, so the effect
  // below keys on `mode` only and reads these through a ref instead.
  const live = useRef({});
  live.current = { active, perform, onState, bridge };

  useEffect(() => {
    if (!mode) return;
    setImportError("");
    const run = live.current.perform;
    const playset = live.current.active;
    const bridge = live.current.bridge;
    if (mode === "json") {
      setJson("");
      return;
    }
    if (mode === "official") {
      setOfficial(null);
      run("official", async () => {
        const result = await bridge.getOfficialPlaysets();
        const playsets = result?.playsets || [];
        setOfficial({
          playsets,
          warnings: result?.warnings || [],
        });
        setSelection(
          playsets.filter((item) => item.isActive).map((item) => item.sourceId),
        );
        return result;
      });
      return;
    }
    if (mode === "export") {
      setExportData(null);
      run("export", async () => {
        const result = await bridge.exportPlayset(playset.id);
        setExportData(result);
        setJson(JSON.stringify(result.document, null, 2));
        return result;
      });
    }
  }, [mode]);

  async function runImport(task, success) {
    setImportError("");
    return live.current.perform(
      "import",
      async () => {
        try {
          return await task();
        } catch (error) {
          // Same cleanup App.perform applies to a toast: the raw IPC wrapper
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
      success,
    );
  }

  function importSelected() {
    const bridge = live.current.bridge;
    live.current.perform(
      "import",
      async () => {
        const result = await bridge.importOfficialPlaysets(selection);
        live.current.onState(result.state);
        onClose();
        return result;
      },
      t("官方播放集已导入"),
    );
  }

  function importText(event) {
    event.preventDefault();
    const bridge = live.current.bridge;
    let requested = "";
    try {
      const parsedDocument = JSON.parse(json);
      if (typeof parsedDocument?.name === "string")
        requested = parsedDocument.name;
    } catch {
      requested = "";
    }
    runImport(
      async () => {
        const result = await bridge.importPlayset(json);
        live.current.onState(result);
        setImportError("");
        onClose();
        return result;
      },
      (result) => {
        const imported = result?.settings?.playsets?.find(
          (item) => item.id === result.settings.activePlaysetId,
        );
        if (!imported?.name) return t("播放集已导入");
        return requested.trim() && requested.trim() !== imported.name
          ? t("已导入为「{0}」，因为已有同名播放集。", { 0: imported.name })
          : t("播放集已导入为「{0}」", { 0: imported.name });
      },
    );
  }

  function importFile() {
    const bridge = live.current.bridge;
    runImport(
      async () => {
        const result = await bridge.importPlaysetFile();
        if (result) {
          live.current.onState(result);
          setImportError("");
          onClose();
        }
        return result;
      },
      t("播放集已导入"),
    );
  }

  if (!mode) return null;
  if (mode === "official" && !official) return null;
  if (mode === "export" && !exportData) return null;

  const title =
    mode === "official"
      ? t("导入官方启动器播放集")
      : mode === "import" || mode === "json"
        ? t("导入播放集 JSON")
        : t("导出当前播放集");

  return (
    <Dialog title={title} onClose={onClose}>
      {mode === "official" ? (
        <>
          <p className="modal-description">
            {t(
              "保留成员、启用状态、顺序和 DLC 选择。会创建新播放集，不修改官方数据。",
            )}
          </p>
          {(official.warnings || []).map((warning, index) => (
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
                  onChange={(event) =>
                    setSelection((previous) =>
                      event.target.checked
                        ? [...previous, item.sourceId]
                        : previous.filter((id) => id !== item.sourceId),
                    )
                  }
                />
                <span>
                  {item.name}
                  <small>
                    {t("{0} 个成员 · {1} 个启用{2}", {
                      0: (item.modOrder || []).length,
                      1: (item.modIds || []).length,
                      2: "",
                    })}
                  </small>
                </span>
              </label>
            ))}
          </div>
          {!official.playsets.length && (
            <p className="inline-note">
              {t("没有找到可导入的官方播放集。")}
            </p>
          )}
          <div className="modal-actions">
            <button type="button" className="button subtle" onClick={onClose}>
              {t("取消")}
            </button>
            <button
              type="button"
              className="button primary"
              disabled={!selection.length}
              onClick={importSelected}
            >
              {t("导入 {0} 个播放集", { 0: selection.length })}
            </button>
          </div>
        </>
      ) : (
        <form onSubmit={mode === "json" ? importText : (e) => e.preventDefault()}>
          <p className="modal-description">
            {mode === "json"
              ? t(
                  "粘贴官方导出的播放集 JSON，或从文件导入。未安装的模组会保留为缺失项。",
                )
              : t(
                  "包含远程模组、启用状态和加载顺序。官方交换格式不包含本地模组及 DLC 选择。",
                )}
          </p>
          {mode === "export" && !!exportData?.omittedLocalMods?.length && (
            <p className="inline-note">
              {t("本次有 {0} 个本地模组不包含在导出文件中。", {
                0: exportData.omittedLocalMods.length,
              })}
            </p>
          )}
          <textarea
            ref={jsonRef}
            className="json-textarea"
            aria-label={t("播放集 JSON")}
            value={json}
            readOnly={mode === "export"}
            onChange={(event) => {
              setJson(event.target.value);
              setImportError("");
            }}
            maxLength={4 * 1024 * 1024}
            spellCheck="false"
            aria-invalid={importError ? "true" : undefined}
            aria-describedby={importError ? "playset-json-error" : undefined}
          />
          {importError && (
            <p className="inline-note" id="playset-json-error" role="alert">
              {message(importError)}
            </p>
          )}
          <div className="modal-actions">
            {mode === "json" ? (
              <>
                <button
                  type="button"
                  className="button subtle"
                  onClick={importFile}
                >
                  <FileJson size={15} aria-hidden="true" />
                  {t("选择文件")}
                </button>
                <button
                  type="submit"
                  className="button primary"
                  disabled={!json.trim()}
                >
                  {t("导入 JSON")}
                </button>
                <button type="button" className="button subtle" onClick={onClose}>
                  {t("取消")}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="button subtle"
                  onClick={() =>
                    live.current.perform(
                      "copy",
                      async () => {
                        const bridge = live.current.bridge;
                        if (bridge.copyText) await bridge.copyText(json);
                        else await navigator.clipboard.writeText(json);
                        return true;
                      },
                      t("JSON 已复制"),
                    )
                  }
                >
                  <Copy size={15} aria-hidden="true" />
                  {t("复制 JSON")}
                </button>
                <button
                  type="button"
                  className="button subtle"
                  onClick={() =>
                    live.current.perform(
                      "export",
                      () =>
                        live.current.bridge.exportPlaysetFile(
                          live.current.active.id,
                        ),
                      t("播放集文件已保存"),
                    )
                  }
                >
                  <Download size={15} aria-hidden="true" />
                  {t("保存文件")}
                </button>
                <button type="button" className="button primary" onClick={onClose}>
                  {t("关闭")}
                </button>
              </>
            )}
          </div>
        </form>
      )}
    </Dialog>
  );
}
