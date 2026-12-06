import Dialog from "../ui/Dialog.jsx";
import LocalModEditor from "../LocalModEditor.jsx";
import ModContextMenu from "../ModContextMenu.jsx";
import ModThumbnail from "../ModThumbnail.jsx";
import PublishDialog from "../PublishDialog.jsx";
import {
  ArrowRight,
  Check,
  Copy,
  FolderOpen,
  Pencil,
  TriangleAlert,
  X,
} from "lucide-react";
import { CampaignProgress, CampaignReview } from "../Campaigns.jsx";
import { CoverageProgress } from "../ModCoverage.jsx";
import { SnapshotProgress } from "../PlaysetSnapshots.jsx";
import { T } from "../i18n.jsx";
import UndoToasts from "../ui/UndoToasts.jsx";
import { dismissUndo, undoRecord } from "./undo.js";
import { useUndoToasts } from "./use-undo.js";
import { api } from "../app/env.js";
import { builtInLabel } from "../default-names.mjs";

export default function AppOverlays({ app }) {
  // t comes from the app bag below.
  const undoToasts = useUndoToasts();
  const {
    active,
    authoring,
    busy,
    campaignReview,
    canLaunch,
    copyMods,
    deleteNext,
    deletePlayset,
    deletingActive,
    detailMod,
    enabled,
    isBusy,
    launch,
    launchPending,
    message,
    modContext,
    modOrder,
    modal,
    mods,
    name,
    nameTaken,
    perform,
    publishing,
    removeMember,
    setAuthoring,
    setCampaignReview,
    setCopyMods,
    setDetailMod,
    setModContext,
    setModal,
    setName,
    setPage,
    setProjectCreation,
    setPublishing,
    setState,
    setToast,
    settings,
    state,
    submitPlayset,
    t,
    toast,
  } = app;
  return (
    <>
      {toast && (
        <div
          className={`toast ${toast.type}`}
          role={toast.type === "error" ? "alert" : "status"}
        >
          {toast.type === "error" ? (
            <TriangleAlert size={18} />
          ) : (
            <Check size={18} />
          )}
          <span>{message(toast.diagnostic ?? toast.text, toast.text)}</span>
          <button aria-label={t("关闭提示")} onClick={() => setToast(null)}>
            <X size={16} />
          </button>
        </div>
      )}
      {modal && (
        <Dialog
          title={
            modal === "delete"
              ? t("删除战役播放集")
              : modal === "rename"
                ? t("重命名播放集")
                : t("创建战役播放集")
          }
          onClose={() => !isBusy && setModal(null)}
        >
          {modal === "delete" ? (
            <>
              <p className="modal-description">
                <T
                  id={
                    "确定删除「{0}」吗？这只会删除此播放集，已安装的模组会保留。"
                  }
                  values={[active.name]}
                />
              </p>
              {/* What actually disappears is the arrangement: which mods were
                  enabled and in what order. Saying so is the difference between
                  "delete a name" and "throw away the order you built". */}
              {modOrder.length > 0 && (
                <p className="inline-note">
                  <T
                    id="本播放集的 {0} 个模组及其顺序会一并删除，其中 {1} 个处于启用状态；删除后需要重新搭配。"
                    values={[modOrder.length, active.modIds.length]}
                  />
                </p>
              )}
              {/* Deleting the playset in use changes what the next launch loads. That
                  switch used to happen silently (round 43: 自用 with 3 mods became 原版
                  with 0), so the successor is named here, before the press. */}
              {deletingActive && deleteNext && (
                <p className="inline-note playset-delete-next">
                  <T
                    id="删除后会自动切换到「{0}」（{1} 个启用模组）。"
                    values={[
                      builtInLabel(deleteNext.name, deleteNext.id, t),
                      (deleteNext.modIds || []).length,
                    ]}
                  />
                </p>
              )}
              <div className="modal-actions">
                <button
                  className="button subtle"
                  disabled={isBusy}
                  onClick={() => setModal(null)}
                >
                  <T id={"取消"} />
                </button>
                <button
                  className="button danger"
                  disabled={isBusy}
                  onClick={deletePlayset}
                >
                  <T id={"删除播放集"} />
                </button>
              </div>
            </>
          ) : (
            <form onSubmit={submitPlayset}>
              <label className="field-label" htmlFor="playset-name">
                <T id={"播放集名称"} />
              </label>
              <input
                id="playset-name"
                className="name-input"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={128}
                placeholder={t("例如：我的 1936")}
                autoComplete="off"
                required
                disabled={isBusy}
              />
              {(modal === "create" || modal === "copy") && (
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={copyMods}
                    onChange={(event) => setCopyMods(event.target.checked)}
                    disabled={isBusy}
                  />
                  <Copy size={15} />
                  <T
                    id={"复制当前播放集的 {0} 个模组"}
                    values={[modOrder.length]}
                  />
                </label>
              )}
              {nameTaken && (
                <p className="inline-note" role="alert">
                  <T
                    id={"已有同名播放集「{0}」，请换一个名称。"}
                    values={[name.trim()]}
                  />
                </p>
              )}
              <div className="modal-actions">
                <button
                  type="button"
                  className="button subtle"
                  disabled={isBusy}
                  onClick={() => setModal(null)}
                >
                  <T id={"取消"} />
                </button>
                <button
                  type="submit"
                  className="button primary"
                  disabled={isBusy || !name.trim() || nameTaken}
                >
                  {modal === "rename" ? t("保存名称") : t("创建播放集")}
                  <ArrowRight size={16} />
                </button>
              </div>
            </form>
          )}
        </Dialog>
      )}
      {modContext && (
        <ModContextMenu
          key={modContext.mod.id}
          request={modContext}
          state={state}
          api={api}
          perform={perform}
          onState={setState}
          onClose={() => setModContext(null)}
          busy={isBusy || launchPending}
          Dialog={Dialog}
          onRemoveMember={removeMember}
          onCreateProject={(mod) => {
            setProjectCreation({ modId: mod.id, name: mod.name });
            setPage("projects");
          }}
        />
      )}
      {detailMod && (
        <Dialog title={detailMod.name} onClose={() => setDetailMod(null)}>
          <div className="mod-detail">
            <ModThumbnail
              api={api}
              mod={detailMod}
              className="mod-detail-artwork"
              eager
              hideWhenEmpty
              maxEdge={512}
            />
            <p>
              {detailMod.source === "workshop"
                ? t("Steam 创意工坊")
                : detailMod.source === "pdx"
                  ? t("Paradox（旧）")
                  : t("本地模组")}{" "}
              · {detailMod.available ? t("文件可用") : t("未安装或文件缺失")}
            </p>
            <dl>
              <dt>
                <T id={"模组版本"} />
              </dt>
              <dd>
                {detailMod.version || t("作者未声明")}
                {detailMod.installedRevision
                  ? t(" · 固定版本 {0}", {
                      0: detailMod.installedRevision,
                    })
                  : ""}
              </dd>
              <dt>
                <T id={"适用游戏版本"} />
              </dt>
              <dd>{detailMod.supportedVersion || t("作者未声明")}</dd>
              <dt>
                <T id={"当前游戏版本"} />
              </dt>
              <dd>{state.game.version || t("未识别")}</dd>
              <dt>
                <T id={"加载顺序参考"} />
              </dt>
              <dd>
                {detailMod.dependencies?.join("、") || t("未声明加载顺序")}
              </dd>
              {detailMod.contentPath && (
                <>
                  <dt>
                    <T id={"本地路径"} />
                  </dt>
                  <dd>
                    <code>{detailMod.contentPath}</code>
                  </dd>
                </>
              )}
            </dl>
            {!!detailMod.dependencies?.length && (
              <p className="modal-description">
                <T
                  id={
                    "此列表可能包含排序或兼容关系，不代表全部都必须启用。必需前置请核对作者说明。"
                  }
                />
              </p>
            )}
            <div className="modal-actions">
              {detailMod.canEdit && api.getLocalModMetadata && (
                <button
                  className="button subtle"
                  disabled={isBusy}
                  onClick={() =>
                    perform("mod-metadata", async () => {
                      const metadata = await api.getLocalModMetadata(
                        detailMod.id,
                      );
                      setAuthoring({
                        kind: "edit",
                        id: detailMod.id,
                        metadata,
                      });
                      setDetailMod(null);
                    })
                  }
                >
                  <Pencil size={15} />
                  <T id={"编辑资料"} />
                </button>
              )}
              {detailMod.canEdit && api.getPublishDraft && (
                <button
                  className="button primary"
                  disabled={isBusy}
                  onClick={() =>
                    perform("publish-draft", async () => {
                      const draft = await api.getPublishDraft(detailMod.id);
                      setPublishing({
                        id: detailMod.id,
                        draft,
                      });
                      setDetailMod(null);
                    })
                  }
                >
                  <T id={"发布到工坊"} />
                  <ArrowRight size={15} />
                </button>
              )}
              {detailMod.available && api.openModFolder && (
                <button
                  className="button subtle"
                  onClick={() =>
                    perform("open", () => api.openModFolder(detailMod.id))
                  }
                >
                  <FolderOpen size={15} />
                  <T id={"所在文件夹"} />
                </button>
              )}
              {detailMod.source !== "local" && api.openModPage && (
                <button
                  className="button primary"
                  onClick={() =>
                    perform("open", () => api.openModPage(detailMod.id))
                  }
                >
                  <T id={"模组来源页"} />
                  <ArrowRight size={15} />
                </button>
              )}
            </div>
          </div>
        </Dialog>
      )}
      {authoring && (
        <LocalModEditor
          request={authoring}
          state={state}
          api={api}
          perform={perform}
          onState={setState}
          onClose={() => setAuthoring(null)}
          busy={isBusy}
          Dialog={Dialog}
        />
      )}
      {publishing && (
        <PublishDialog
          request={publishing}
          api={api}
          perform={perform}
          busy={isBusy}
          Dialog={Dialog}
          onClose={() => setPublishing(null)}
          onAccountSettings={() => {
            setPublishing(null);
            setPage("settings");
          }}
        />
      )}
      <CampaignReview
        review={campaignReview}
        Dialog={Dialog}
        busy={isBusy || launchPending}
        canLaunch={canLaunch}
        onClose={() => setCampaignReview(null)}
        onContinue={launch}
        onRestore={() =>
          perform("campaign-restore", async () => {
            const restored = await api.restoreCampaignConfiguration(
              campaignReview.campaign.id,
            );
            setState(restored);
            setCampaignReview(
              await api.reviewCampaign(campaignReview.campaign.id),
            );
            return restored;
          })
        }
      />
      <CampaignProgress api={api} active={busy.startsWith("campaign-")} />
      <SnapshotProgress api={api} active={busy.startsWith("snapshot-")} />
      <CoverageProgress api={api} active={busy.startsWith("coverage-")} />
      {app.undoNotice ? (
        <p className="ui-undo__notice" role="alert">
          {app.undoNotice}
        </p>
      ) : null}
      <UndoToasts
        toasts={undoToasts.map((toast) => ({
          id: toast.id,
          text: toast.label,
          ...(toast.link
            ? {
                actionLabel: toast.link.label,
                onAction: async () => {
                  dismissUndo(toast.id);
                  await toast.link.run?.();
                },
              }
            : {}),
        }))}
        drawerOpen={Boolean(app.depsOpen)}
        onDismiss={dismissUndo}
        onUndo={async (id) => {
          const result = await undoRecord(id);
          if (!result.ok && result.reason !== "missing")
            app.setUndoNotice(`${t("撤销失败：{0}", { 0: result.reason })}`);
        }}
      />
    </>
  );
}
