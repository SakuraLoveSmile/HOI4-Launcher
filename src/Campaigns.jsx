import React, { useEffect, useState } from "react";
import { Archive, FolderOpen, Pencil, Play, Plus, Save } from "lucide-react";
import { useI18n, T } from "./i18n.jsx";
import "./campaigns.css";

export const changeLabels = {
  game: "游戏版本变化",
  "mods-added": "新增启用模组",
  "mods-removed": "停用或移除模组",
  order: "加载顺序变化",
  "mod-version": "模组版本变化",
  "mod-content": "模组内容变化",
  dlc: "DLC 选择变化",
  settings: "游戏设置变化",
  mode: "启动模式变化",
  unverified: "模组内容尚未核实",
};
export function EnvironmentChanges({
  changes = [],
  emptyKey = "与档案记录的配置一致。",
}) {
  const { t } = useI18n();
  return changes.length ? (
    <ul className="environment-changes">
      {changes.map((item, index) => (
        <li key={index}>
          <strong>{t(changeLabels[item.kind] || "配置变化")}</strong>
          {item.name && <span>{item.name}</span>}
          {item.kind !== "unverified" && (
            <details>
              <summary>{t("查看差异")}</summary>
              <div className="environment-diff">
                <pre>{JSON.stringify(item.before ?? null, null, 2)}</pre>
                <pre>{JSON.stringify(item.after ?? null, null, 2)}</pre>
              </div>
            </details>
          )}
        </li>
      ))}
    </ul>
  ) : (
    <p className="inline-note">{t(emptyKey)}</p>
  );
}
export function CampaignReview({
  review,
  Dialog,
  busy,
  canLaunch,
  onClose,
  onContinue,
  onPrepared,
  onRestore,
}) {
  const { t, locale } = useI18n();
  if (!review) return null;
  return (
    <Dialog title={t("继续战役前检查")} onClose={onClose}>
      <div className="campaign-review">
        <h3>{review.campaign.name}</h3>
        <p>{review.campaign.filename}</p>
        <p className="section-description">
          {t(
            "已比较游戏版本、模组顺序与内容、DLC 和游戏设置。差异提示不等同存档兼容性验证。",
          )}
        </p>
        <EnvironmentChanges changes={review.changes} />
        <p className="performance-hint">
          {t("检查时间")} · {new Date(review.checkedAt).toLocaleString(locale)}
        </p>
        <div className="campaign-actions">
          <button className="button subtle" disabled={busy} onClick={onRestore}>
            {t("恢复记录配置并重新检查")}
          </button>
          <button
            className="button primary"
            disabled={busy || !canLaunch}
            onClick={() =>
              onContinue({
                campaignId: review.campaign.id,
                reviewId: review.reviewId,
              })
            }
          >
            <Play size={15} />
            {t("使用当前配置继续")}
          </button>
        </div>
        <p className="performance-hint">
          {t("恢复配置会创建新播放集；恢复实际 Mod 文件请使用组合快照。")}
        </p>
      </div>
    </Dialog>
  );
}
export function CampaignProgress({ api, active }) {
  const { t } = useI18n();
  const [progress, setProgress] = useState(null);
  useEffect(() => {
    if (!active || !api.getCampaignProgress) return;
    let alive = true;
    const refresh = () =>
      api
        .getCampaignProgress()
        .then((v) => {
          if (alive) setProgress(v);
        })
        .catch(() => {});
    refresh();
    const timer = setInterval(refresh, 600);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [api, active]);
  if (!active) return null;
  return (
    <div className="campaign-progress" role="status">
      <span>
        {t("正在检查模组内容或备份存档…")}
        {progress?.progress &&
          ` ${progress.progress.index} / ${progress.progress.total}`}
      </span>
      <button
        className="text-button"
        disabled={!progress?.canCancel}
        onClick={() => api.cancelCampaignCheck?.()}
      >
        {t("取消检查")}
      </button>
    </div>
  );
}
export default function Campaigns({
  api,
  state,
  perform,
  busy,
  Dialog,
  onState,
  onReview,
  onPrepared,
  selectCampaignId,
}) {
  const { t, message } = useI18n();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [notes, setNotes] = useState("");
  const [backupId, setBackupId] = useState("");
  const [confirm, setConfirm] = useState(null);
  const [found, setFound] = useState(null);
  const [log, setLog] = useState(null);
  const [nextNote, setNextNote] = useState("");
  const [rename, setRename] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [frozen, setFrozen] = useState(null);
  const [freezing, setFreezing] = useState(null);
  const [peaks, setPeaks] = useState({});
  const selected =
    data?.campaigns.find((item) => item.id === selectedId) ||
    data?.campaigns[0];
  useEffect(() => {
    // Drop import / command links can open the page on a specific campaign.
    if (
      selectCampaignId &&
      data?.campaigns?.some((item) => item.id === selectCampaignId)
    )
      setSelectedId(selectCampaignId);
  }, [selectCampaignId, data]);

  async function refresh() {
    try {
      setData(await api.getCampaigns());
      setError("");
    } catch (e) {
      setError(e.message);
    }
    if (api.discoverCampaigns)
      api
        .discoverCampaigns()
        .then(setFound)
        .catch(() => setFound(null));
  }
  useEffect(() => {
    let alive = true;
    api
      .getCampaigns?.()
      .then((v) => alive && setData(v))
      .catch((e) => alive && setError(e.message));
    api
      .discoverCampaigns?.()
      .then((v) => alive && setFound(v))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [
    api,
    state.settings.activeGameInstanceId,
    state.settings.activePlaysetId,
    state.settings.playsets,
  ]);
  useEffect(() => {
    setNotes(selected?.notes || "");
    setBackupId(selected?.backups?.at(-1)?.id || "");
    setRename("");
  }, [selected?.id, selected?.updatedAt]);
  useEffect(() => {
    let alive = true;
    if (!selected || !api.getCampaignLog) {
      setLog(null);
      return undefined;
    }
    api
      .getCampaignLog(selected.id)
      .then((value) => {
        if (!alive) return;
        setLog(value);
        setNextNote(value?.nextNote || "");
      })
      .catch(() => alive && setLog(null));
    return () => {
      alive = false;
    };
  }, [api, selected?.id, selected?.updatedAt, data]);
  useEffect(() => {
    let alive = true;
    if (!selected || !api.planCampaignFreeze) return undefined;
    api
      .planCampaignFreeze(selected.id)
      .then((value) => alive && setFrozen(value))
      .catch(() => alive && setFrozen(null));
    return () => {
      alive = false;
    };
  }, [api, selected?.id]);

  // Contract 7.5: the log shows the performance peaks of the session a play belongs to.
  useEffect(() => {
    const ids = (log?.entries || [])
      .map((entry) => entry.performanceSessionId)
      .filter(Boolean)
      .slice(0, 5);
    if (!ids.length || !api.getGamePerformanceSession) return undefined;
    let alive = true;
    Promise.all(
      ids.map((id) => api.getGamePerformanceSession(id).catch(() => null)),
    ).then((list) => {
      if (!alive) return;
      const map = {};
      list.forEach((session, index) => {
        if (session) map[ids[index]] = session;
      });
      setPeaks(map);
    });
    return () => {
      alive = false;
    };
  }, [api, log]);

  useEffect(() => {
    if (!freezing || !api.getCampaignFreezeProgress) return undefined;
    let alive = true;
    const tick = () =>
      api
        .getCampaignFreezeProgress()
        .then((value) => {
          if (!alive) return;
          setFreezing(value);
          if (!value.running) {
            setFrozen(null);
            setTimeout(() => alive && setFreezing(null), 600);
          }
        })
        .catch(() => {});
    const timer = setInterval(tick, 500);
    tick();
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [api, Boolean(freezing?.running)]);

  async function action(kind, task) {
    return perform("campaign-" + kind, async () => {
      const result = await task();
      if (result !== null) await refresh();
      return result;
    });
  }

  const bytes = (value) => {
    if (!Number.isFinite(value) || value <= 0) return "—";
    const units = ["B", "KB", "MB", "GB"];
    let size = value;
    let unit = 0;
    while (size >= 1024 && unit < units.length - 1) {
      size /= 1024;
      unit += 1;
    }
    return size.toFixed(unit ? 1 : 0) + " " + units[unit];
  };

  const pill = (campaign) => {
    const status = campaign.status || { kind: "same" };
    switch (status.kind) {
      case "save-missing":
        return { text: t("存档文件缺失"), tone: "bad" };
      case "mods-missing":
        return { text: t("缺 {0} 个模组", { 0: status.count }), tone: "bad" };
      case "frozen":
        return { text: t("已冻结 · 不受更新影响"), tone: "ok" };
      case "mods-updated":
        return {
          text: t("{0} 个模组有更新", { 0: status.count }),
          tone: "warn",
        };
      case "config-changed":
        return {
          text: t("发现 {0} 项配置变化", { 0: status.count }),
          tone: "warn",
        };
      case "new":
        return { text: t("新绑定"), tone: "dim" };
      default:
        return { text: t("配置一致"), tone: "ok" };
    }
  };

  const comparisonText = (item) => {
    switch (item.kind) {
      case "updated":
        return {
          title: t("{0} 有更新", { 0: item.name }),
          detail:
            item.source === "workshop"
              ? t("Steam 创意工坊推送，在你上次游玩之后")
              : t("本地文件在上次游玩之后有改动"),
          tone: "warn",
        };
      case "missing":
        return {
          title: t("缺少 {0}", { 0: item.name }),
          detail:
            item.reason === "unsubscribed"
              ? t("已在 Steam 取消订阅，本机没有文件")
              : t("本机文件缺失"),
          tone: "bad",
        };
      case "added":
        return {
          title: t("新增 {0}", { 0: item.name }),
          detail: "",
          tone: "secondary",
        };
      case "removed":
        return {
          title: t("移除 {0}", { 0: item.name }),
          detail: "",
          tone: "secondary",
        };
      case "moved":
        return {
          title: t("调整了 {0} 的顺序", { 0: item.name }),
          detail: item.before
            ? t("现在排在 {0} 之前", { 0: item.before })
            : t("现在排在最后"),
          tone: "secondary",
        };
      case "disabled":
        return {
          title: t("停用 {0}", { 0: item.name }),
          detail: "",
          tone: "secondary",
        };
      case "enabled":
        return {
          title: t("启用 {0}", { 0: item.name }),
          detail: "",
          tone: "secondary",
        };
      case "dlc":
        return {
          title: t("DLC 有变化"),
          detail: t("启用了 {0} 个、停用了 {1} 个", {
            0: item.enabledCount,
            1: item.disabledCount,
          }),
          tone: "secondary",
        };
      case "game":
        return {
          title: t("游戏版本 {0} → {1}", { 0: item.from, 1: item.to }),
          detail: t("游戏已更新"),
          tone: "secondary",
        };
      case "mode":
        return {
          title: t("启动模式改为{0}", {
            0: item.to === "debug" ? t("调试模式") : t("标准模式"),
          }),
          detail: "",
          tone: "secondary",
        };
      case "settings":
        return {
          title: t("游戏内设置有变化"),
          detail: t("{0} 项和上次游玩时不同", { 0: item.count }),
          tone: "secondary",
        };
      case "unchanged":
        return {
          title: t("其余配置和上次游玩时相同"),
          detail: "",
          tone: "ok",
        };
      default:
        return {
          title: t("已以当前配置为基准"),
          detail: t("从下一次游玩开始比对变化"),
          tone: "secondary",
        };
    }
  };
  const tone = (value) => "campaign-dot campaign-dot--" + value;

  return (
    <div className="campaigns-page">
      <div className="campaigns-head">
        <p className="campaigns-sub">
          {t("{0} 场战役 · 存档目录 save games", {
            0: data?.campaigns.length || 0,
          })}
        </p>
        <button
          type="button"
          className="ui-btn ui-btn--sm"
          disabled={busy || state.launchStatus?.running}
          onClick={() =>
            action("bind", async () => {
              const result = await api.bindCampaign({});
              if (result) setSelectedId(result.id);
              return result;
            })
          }
        >
          <Plus aria-hidden="true" size={15} />
          {t("手动绑定存档")}
        </button>
      </div>
      {data?.otherInstances > 0 ? (
        <p className="campaigns-note">
          {t("另有 {0} 个档案属于其他游戏版本", { 0: data.otherInstances })}
        </p>
      ) : null}

      {found?.items?.length ? (
        <section className="campaigns-found" aria-labelledby="found-title">
          <div className="campaigns-found__head">
            <div>
              <h2 id="found-title">
                {t("在 save games 目录发现 {0} 个还没绑定的存档", {
                  0: found.total,
                })}
              </h2>
              <p className="campaigns-note">
                {t("绑定时以当前配置为基准，并先备份一次存档。")}
              </p>
            </div>
            <button
              type="button"
              className="ui-btn ui-btn--link"
              disabled={busy}
              onClick={() =>
                action("dismiss", async () => {
                  const result = await api.dismissCampaignSaves({
                    filenames: found.items.map((item) => item.filename),
                  });
                  return result;
                })
              }
            >
              {t("全部忽略")}
            </button>
          </div>
          <ul className="campaigns-found__grid">
            {found.items.map((item) => (
              <li key={item.filename} className="campaigns-found__item">
                <div>
                  <p className="campaigns-found__title">
                    {item.header?.player
                      ? t("{0} · 游戏内 {1}", {
                          0: item.header.player,
                          1: item.header.date || "—",
                        })
                      : item.filename}
                  </p>
                  <p className="campaigns-note">
                    {item.filename} ·{" "}
                    {new Date(item.modifiedAt).toLocaleString()}
                  </p>
                </div>
                <button
                  type="button"
                  className="ui-btn ui-btn--sm"
                  disabled={busy}
                  onClick={() =>
                    action("bind", async () => {
                      const record = await api.bindCampaignFile({
                        filename: item.filename,
                      });
                      if (record) setSelectedId(record.id);
                      return record;
                    })
                  }
                >
                  {t("绑定")}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {error ? (
        <p role="alert" className="campaigns-note">
          {message(error)}
        </p>
      ) : null}
      {(data?.notices || []).map((value, index) => (
        <p key={index} className="campaigns-note">
          {message(value)}
        </p>
      ))}

      {data && !data.campaigns.length ? (
        <section className="deps-card campaigns-empty">
          <Archive aria-hidden="true" size={28} />
          <h2>{t("当前版本暂无战役档案")}</h2>
          <p className="campaigns-note">
            {data.otherInstances > 0
              ? t(
                  "另有 {0} 个战役档案属于其他版本实例；切回对应版本即可查看。",
                  {
                    0: data.otherInstances,
                  },
                )
              : t("选择 save games 目录中的存档，开始记录这场战役。")}
          </p>
        </section>
      ) : null}

      {data?.campaigns.length ? (
        <div className="campaigns-columns">
          <ul className="campaigns-list" aria-label={t("战役列表")}>
            {data.campaigns.map((campaign) => {
              const badge = pill(campaign);
              return (
                <li key={campaign.id}>
                  <button
                    type="button"
                    className={
                      "campaigns-item" +
                      (selected?.id === campaign.id ? " is-selected" : "")
                    }
                    aria-pressed={selected?.id === campaign.id}
                    onClick={() => setSelectedId(campaign.id)}
                  >
                    <span className="campaigns-item__name">
                      {campaign.name}
                    </span>
                    <span className="campaigns-item__meta">
                      {[
                        campaign.country,
                        campaign.gameDate
                          ? t("游戏内 {0}", { 0: campaign.gameDate })
                          : null,
                        campaign.environment?.playset?.name,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    <span className="campaigns-item__foot">
                      <span className={"pill pill-" + badge.tone}>
                        {badge.text}
                      </span>
                      <span className="campaigns-item__when">
                        {campaign.playtime?.lastPlayedAt
                          ? t("上次 {0}", {
                              0: new Date(
                                campaign.playtime.lastPlayedAt,
                              ).toLocaleString(),
                            })
                          : t("还没有游玩记录")}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          {selected ? (
            <section className="campaigns-detail" aria-labelledby="camp-title">
              <p className="campaigns-detail__eyebrow">
                {[
                  selected.country,
                  selected.gameDate
                    ? t("游戏内 {0}", { 0: selected.gameDate })
                    : null,
                  t("存档 {0}", { 0: selected.filename }),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <div className="campaigns-detail__title">
                <h2 id="camp-title">{selected.name}</h2>
                <button
                  type="button"
                  className="ui-btn ui-btn--icon-sm"
                  aria-label={t("重命名战役")}
                  disabled={busy}
                  onClick={() => {
                    setRenaming(true);
                    setRename(selected.name);
                  }}
                >
                  <Pencil aria-hidden="true" size={14} />
                </button>
              </div>
              {renaming ? (
                <div className="campaigns-note-row">
                  <input
                    className="ui-input"
                    aria-label={t("战役名称")}
                    value={rename}
                    maxLength={128}
                    onChange={(event) => setRename(event.target.value)}
                  />
                  <button
                    type="button"
                    className="ui-btn ui-btn--sm"
                    disabled={busy}
                    onClick={() => {
                      setRenaming(false);
                      setRename("");
                    }}
                  >
                    {t("取消")}
                  </button>
                  <button
                    type="button"
                    className="ui-btn ui-btn--gold ui-btn--sm"
                    disabled={busy || !rename.trim()}
                    onClick={() =>
                      action("rename", async () => {
                        const result = await api.updateCampaign(selected.id, {
                          name: rename.trim(),
                          notes,
                        });
                        setRenaming(false);
                        setRename("");
                        return result;
                      })
                    }
                  >
                    {t("确认")}
                  </button>
                </div>
              ) : null}
              <p className="campaigns-note">
                {[
                  t("播放集 {0}", {
                    0: selected.environment?.playset?.name || "—",
                  }),
                  t("累计游玩 {0}", {
                    0: selected.playtime?.totalMs
                      ? Math.round(selected.playtime.totalMs / 60000) +
                        " " +
                        t("分钟")
                      : "—",
                  }),
                ].join(" · ")}
              </p>

              <h3 className="campaigns-h3">{t("和上次游玩时相比")}</h3>
              <ul className="campaigns-compare">
                {(selected.comparison || []).map((item, index) => {
                  const line = comparisonText(item);
                  return (
                    <li key={index} className="campaigns-compare__item">
                      <span className={tone(line.tone)} aria-hidden="true" />
                      <div>
                        <p className="campaigns-compare__title">{line.title}</p>
                        {line.detail ? (
                          <p className="campaigns-note">{line.detail}</p>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
              <h3 className="campaigns-h3">{t("继续")}</h3>
              <div className="campaigns-continue">
                <button
                  type="button"
                  className="ui-btn ui-btn--gold"
                  disabled={
                    busy ||
                    !selected.available ||
                    selected.status?.kind === "mods-missing"
                  }
                  onClick={() =>
                    action("review", async () => {
                      const prepared = await api.prepareCampaignContinue(
                        selected.id,
                      );
                      const result = await api.reviewCampaign(selected.id);
                      onReview(result);
                      onPrepared?.(prepared);
                      return result;
                    })
                  }
                >
                  <Play aria-hidden="true" size={15} />
                  {t("按当时的配置继续")}
                </button>
                <p className="campaigns-note">
                  {!selected.available
                    ? t("存档文件缺失或不可读取。")
                    : selected.status?.kind === "mods-missing"
                      ? t(
                          "先补齐缺失的模组，才能按当时的配置继续；联机时所有玩家的模组要一致。",
                        )
                      : t(
                          "会切回上次游玩时的播放集与 DLC，然后读取这份存档。模组更新已经生效，没法回退。",
                        )}
                </p>
                <button
                  type="button"
                  className="ui-btn ui-btn--sm"
                  disabled={busy || !selected.available}
                  onClick={() =>
                    action("folder", () => api.openCampaignFolder(selected.id))
                  }
                >
                  <FolderOpen aria-hidden="true" size={14} />
                  {t("打开存档位置")}
                </button>
              </div>

              <h3 className="campaigns-h3">{t("冻结")}</h3>
              {freezing?.running ? (
                <div className="campaigns-progress">
                  <p className="campaigns-note">
                    {t("正在复制 {0} / {1}：{2}", {
                      0: freezing.done,
                      1: freezing.total,
                      2: freezing.currentName || "",
                    })}
                  </p>
                  <progress
                    className="campaigns-progress__bar"
                    max={Math.max(1, freezing.total)}
                    value={freezing.done}
                  />
                  <button
                    type="button"
                    className="ui-btn ui-btn--sm"
                    onClick={() => api.cancelCampaignFreeze?.()}
                  >
                    {t("取消冻结")}
                  </button>
                </div>
              ) : null}
              {selected.frozen ? (
                <div className="campaigns-freeze">
                  <p className="campaigns-freeze__title">
                    {t("已冻结 · {0} 个模组使用本地副本", {
                      0: selected.frozen.projectIds?.length || 0,
                    })}
                  </p>
                  <button
                    type="button"
                    className="ui-btn ui-btn--sm"
                    disabled={busy}
                    onClick={() => setConfirm({ kind: "unfreeze" })}
                  >
                    {t("解除冻结")}
                  </button>
                </div>
              ) : frozen && frozen.modCount === 0 ? (
                <p className="campaigns-note">
                  {t("这局没有使用模组，只记录 DLC 和游戏版本，不需要冻结。")}
                </p>
              ) : (
                <div className="campaigns-freeze">
                  <div>
                    <p className="campaigns-freeze__title">
                      {t("冻结这局的模组")}
                    </p>
                    <p className="campaigns-note">
                      {frozen
                        ? t(
                            "把这局用到的 {0} 个模组复制成本地版本（约 {1}），以后 Steam 更新不会再影响这份存档。",
                            {
                              0: frozen.modCount,
                              1: bytes(frozen.bytes),
                            },
                          )
                        : t("正在估算…")}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="ui-btn ui-btn--sm"
                    disabled={busy || !frozen?.modCount}
                    onClick={() => setConfirm({ kind: "freeze" })}
                  >
                    {t("冻结")}
                  </button>
                </div>
              )}
              <h3 className="campaigns-h3">{t("战役日志")}</h3>
              {log?.entries?.length ? (
                <ol className="campaigns-log">
                  {log.entries.map((entry) => (
                    <li key={entry.id} className="campaigns-log__item">
                      <span className="campaigns-log__dot" aria-hidden="true" />
                      <div>
                        <p className="campaigns-log__title">
                          {entry.note ||
                            (entry.gameDate
                              ? t("游戏内 {0}", { 0: entry.gameDate })
                              : t("一次游玩"))}
                        </p>
                        <p className="campaigns-note">
                          {[
                            new Date(entry.startedAt).toLocaleString(),
                            entry.durationMs
                              ? t("游玩 {0} 分钟", {
                                  0: Math.round(entry.durationMs / 60000),
                                })
                              : null,
                            entry.exit?.crashed
                              ? t("异常退出（{0}）", {
                                  0: entry.exit.code ?? "?",
                                })
                              : null,
                            peaks[entry.performanceSessionId]?.cpuPeakPercent !=
                            null
                              ? t("CPU 峰值 {0}%", {
                                  0: Math.round(
                                    peaks[entry.performanceSessionId]
                                      .cpuPeakPercent,
                                  ),
                                })
                              : null,
                            peaks[entry.performanceSessionId]?.memoryPeakBytes
                              ? t("内存峰值 {0}", {
                                  0: bytes(
                                    peaks[entry.performanceSessionId]
                                      .memoryPeakBytes,
                                  ),
                                })
                              : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="campaigns-note">
                  {t(
                    "还没有游玩记录。从这里启动后，每次游玩的时长、性能和备注都会记在这场战役下。",
                  )}
                </p>
              )}
              <div className="campaigns-note-row">
                <input
                  className="ui-input"
                  aria-label={t("给下一次游玩写备注")}
                  placeholder={t("给下一次游玩写一句备注")}
                  maxLength={200}
                  value={nextNote}
                  onChange={(event) => setNextNote(event.target.value)}
                />
                <button
                  type="button"
                  className="ui-btn ui-btn--sm"
                  disabled={busy}
                  onClick={() =>
                    action("note", async () => {
                      await api.setCampaignNextNote(selected.id, nextNote);
                      return true;
                    })
                  }
                >
                  {t("记到下一次")}
                </button>
              </div>

              <details className="campaigns-more">
                <summary>{t("更多操作")}</summary>
                <div className="campaigns-more__body">
                  <label className="campaigns-note">
                    {t("战役备注")}
                    <textarea
                      className="ui-input"
                      aria-label={t("战役备注")}
                      rows={3}
                      value={notes}
                      onChange={(event) => setNotes(event.target.value)}
                    />
                  </label>
                  {(selected.backups || []).length ? (
                    <label className="campaigns-note">
                      {t("存档备份")}
                      <select
                        className="ui-input"
                        aria-label={t("存档备份")}
                        value={backupId}
                        onChange={(event) => setBackupId(event.target.value)}
                      >
                        {(selected.backups || []).map((backup) => (
                          <option key={backup.id} value={backup.id}>
                            {new Date(backup.createdAt).toLocaleString()}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                  <div className="campaigns-note-row">
                    <button
                      type="button"
                      className="ui-btn ui-btn--sm"
                      disabled={busy}
                      onClick={() =>
                        action("notes", async () => {
                          const result = await api.updateCampaign(selected.id, {
                            name: selected.name,
                            notes,
                          });
                          return result;
                        })
                      }
                    >
                      <Save aria-hidden="true" size={14} />
                      {t("保存备注")}
                    </button>
                    <button
                      type="button"
                      className="ui-btn ui-btn--sm"
                      disabled={busy || !selected.available}
                      onClick={() =>
                        action("backup", () => api.backupCampaign(selected.id))
                      }
                    >
                      {t("立即备份")}
                    </button>
                    <button
                      type="button"
                      className="ui-btn ui-btn--sm"
                      disabled={busy || !backupId}
                      onClick={() => setConfirm({ kind: "backup", backupId })}
                    >
                      {t("恢复选中备份")}
                    </button>
                    <button
                      type="button"
                      className="ui-btn ui-btn--sm"
                      disabled={busy}
                      onClick={() => setConfirm({ kind: "accept" })}
                    >
                      {t("将当前配置记为新基准")}
                    </button>
                  </div>
                </div>
              </details>
            </section>
          ) : null}
        </div>
      ) : null}
      {confirm && selected ? (
        <Dialog
          title={
            confirm.kind === "freeze"
              ? t("冻结「{0}」的模组？", { 0: selected.name })
              : confirm.kind === "unfreeze"
                ? t("解除冻结")
                : confirm.kind === "backup"
                  ? t("恢复存档备份")
                  : confirm.kind === "rename"
                    ? t("重命名战役")
                    : t("更新配置基准")
          }
          onClose={() => setConfirm(null)}
        >
          <p>
            {confirm.kind === "freeze"
              ? t(
                  "会把 {0} 个模组（约 {1}）复制成本地项目，副本会占用磁盘空间，而且不能撤销。",
                  {
                    0: frozen?.modCount || 0,
                    1: bytes(frozen?.bytes || 0),
                  },
                )
              : confirm.kind === "unfreeze"
                ? t(
                    "解除后这场战役改回使用 Steam 创意工坊的版本；本地副本保留在本地项目里，可以在那里删除。",
                  )
                : confirm.kind === "backup"
                  ? t("将恢复所选备份，并先保存当前存档。请确认游戏已退出。")
                  : confirm.kind === "accept"
                    ? t(
                        "将当前组合与实际 Mod 内容记为此存档的新基准，旧配置记录会保留。请确认它适用于这份存档。",
                      )
                    : t("输入新的战役名称。")}
          </p>
          {confirm.kind === "rename" ? (
            <input
              className="ui-input"
              aria-label={t("战役名称")}
              value={rename}
              maxLength={128}
              onChange={(event) => setRename(event.target.value)}
            />
          ) : null}
          <div className="campaign-actions">
            <button
              type="button"
              className="ui-btn"
              disabled={busy}
              onClick={() => setConfirm(null)}
            >
              {t("取消")}
            </button>
            <button
              type="button"
              className="ui-btn ui-btn--gold"
              disabled={busy}
              onClick={() =>
                action(confirm.kind, async () => {
                  const kind = confirm.kind;
                  const backup = confirm.backupId;
                  // The dialog stays up until the work is done: closing it first made
                  // the page look finished while the save was still being written.
                  if (kind === "freeze") {
                    setFreezing({
                      running: true,
                      done: 0,
                      total: frozen?.modCount || 0,
                      currentName: "",
                    });
                    return api
                      .freezeCampaign(selected.id)
                      .finally(() => setFrozen(null));
                  }
                  if (kind === "unfreeze")
                    return api.unfreezeCampaign(selected.id);
                  if (kind === "backup")
                    return api.restoreCampaignBackup(selected.id, backup);
                  if (kind === "rename") {
                    const result = await api.updateCampaign(selected.id, {
                      name: rename.trim() || selected.name,
                      notes,
                    });
                    setRename("");
                    return result;
                  }
                  return api.acceptCampaignEnvironment(selected.id);
                }).finally(() => setConfirm(null))
              }
            >
              {t("确认")}
            </button>
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}
