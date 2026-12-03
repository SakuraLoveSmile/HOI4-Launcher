import React, { useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowRight,
  Check,
  ExternalLink,
  Layers3,
  Play,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";
import { useI18n } from "../../i18n.jsx";
import { changeLabels } from "../../Campaigns.jsx";
import { api } from "../../app/env.js";
import Button from "../../ui/Button.jsx";
import Select from "../../ui/Select.jsx";
import MapArtwork from "./MapArtwork.jsx";
import "./home.css";

const clock = (value) => {
  if (!Number.isFinite(value)) return "—";
  const seconds = Math.max(0, Math.floor(value / 1000));
  return [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
};

const gib = (bytes) =>
  Number.isFinite(bytes) ? (bytes / 1024 ** 3).toFixed(1) + " GiB" : "—";

// 总览 (docs/ui-refactor/pages/home.md). One layout: the continue card plus three
// small cards. Launching, the playset and the game version live in the sidebar dock.
export default function HomePage({ app }) {
  const { t, message, locale } = useI18n();
  const {
    active,
    busy,
    canLaunch,
    enabled,
    launch,
    missing,
    openPage,
    perform,
    setCampaignReview,
    state,
  } = app;
  const [campaignData, setCampaignData] = useState(null);
  const [performanceData, setPerformanceData] = useState(null);
  const [news, setNews] = useState(null);
  const [selectedId, setSelectedId] = useState("");
  const generation = useRef(0);

  const stamp = JSON.stringify([
    state.settings.activeGameInstanceId,
    state.settings.activePlaysetId,
    state.settings.playsets,
    state.settings.gameOptions,
    state.settings.disabledDlcIds,
    state.game.version,
    state.paths.userData,
    state.mods.map((mod) => [mod.id, mod.version, mod.available]),
    state.dlc?.items,
    Boolean(state.launchStatus?.running),
  ]);

  useEffect(() => {
    const current = ++generation.current;
    let alive = true;
    const store = (setter) => (data, error) => {
      if (alive && current === generation.current)
        setter({ stamp, data, error });
    };
    const readCampaigns = store(setCampaignData);
    const readPerformance = store(setPerformanceData);
    api
      .getCampaigns?.()
      .then((data) => readCampaigns(data))
      .catch((error) => readCampaigns(null, error.message || String(error)));
    api
      .getGamePerformance?.()
      .then((data) => readPerformance(data))
      .catch((error) => readPerformance(null, error.message || String(error)));
    return () => {
      alive = false;
    };
  }, [api, stamp]);

  useEffect(() => {
    let alive = true;
    const read = () => {
      api
        .getNews?.()
        .then((data) => alive && setNews(data))
        .catch(
          () =>
            alive &&
            setNews({
              items: [],
              source: "unavailable",
              error: "暂时无法读取公告。",
            }),
        );
    };
    read();
    return () => {
      alive = false;
    };
  }, [api]);

  const campaigns =
    (campaignData?.stamp === stamp && campaignData.data?.campaigns) || [];
  const notices =
    (campaignData?.stamp === stamp && campaignData.data?.notices) || [];
  const preferred =
    campaigns.find(
      (item) =>
        item.available &&
        !state.continueGame?.remote &&
        item.filename.replace(/\\/g, "/").toLowerCase() ===
          state.continueGame?.filename?.replace(/\\/g, "/").toLowerCase(),
    ) ||
    campaigns.find((item) => item.available) ||
    campaigns[0];
  const campaign =
    campaigns.find((item) => item.id === selectedId) || preferred;
  const save = state.continueGame;
  const continueAvailable = campaign
    ? campaign.available
    : !notices.length && Boolean(save?.available);
  const changes = (campaign?.changes || []).filter((item) => !item.unverified);
  const loading = !campaignData;

  async function review() {
    if (!campaign) return launch({ resume: true });
    const result = await perform("campaign-review", () =>
      api.reviewCampaign(campaign.id),
    );
    if (result) setCampaignReview(result);
  }

  const formatDate = (value) => {
    const date = value ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(date);
  };

  const sessions = (
    (performanceData?.stamp === stamp && performanceData.data?.sessions) ||
    []
  )
    .filter((item) => item.instanceId === state.settings.activeGameInstanceId)
    .sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
  const session = sessions[0];
  const disabledDlc = new Set(state.dlc?.disabledIds || []);
  const enabledDlc = (state.dlc?.items || []).filter(
    (item) => !disabledDlc.has(item.id),
  ).length;
  const incompatible = enabled.filter(
    (mod) => mod.compatibility === "different",
  ).length;
  // Only the most important problem is listed (home.md 2.3).
  const problem = missing.length
    ? t("{0} 个已启用模组文件缺失", { 0: missing.length })
    : incompatible
      ? t("{0} 个模组版本不匹配", { 0: incompatible })
      : "";
  const title = campaign
    ? campaign.name
    : save?.available
      ? save.title || save.filename
      : t("尚无可继续的存档");
  const meta = campaign
    ? [
        t("本地存档 {0}", { 0: campaign.filename }),
        campaign.lastPlayedAt
          ? t("上次游玩 {0}", { 0: formatDate(campaign.lastPlayedAt) })
          : "",
        active ? t("播放集 {0}", { 0: active.name }) : "",
      ]
        .filter(Boolean)
        .join(" · ")
    : save?.available
      ? save.filename || ""
      : "";

  return (
    <div className="home">
      <section
        className="ui-card ui-card--roomy home-continue"
        aria-labelledby="continue-title"
      >
        <div className="home-continue__art" aria-hidden="true">
          <MapArtwork />
        </div>
        <div className="home-continue__body">
          <span className="home-continue__eyebrow">{t("继续战役")}</span>
          <h2 className="home-continue__title" id="continue-title">
            {loading ? t("正在读取…") : <span translate="no">{title}</span>}
          </h2>
          {meta ? (
            <p className="home-continue__meta" translate="no">
              {meta}
            </p>
          ) : null}
          {campaigns.length > 1 ? (
            <Select
              className="home-continue__select"
              label={t("选择战役档案")}
              value={campaign?.id || ""}
              onChange={setSelectedId}
              options={campaigns.map((item) => ({
                value: item.id,
                label: item.name,
              }))}
            />
          ) : null}
          {notices.map((notice, index) => (
            <p className="home-continue__status" key={index}>
              <TriangleAlert aria-hidden="true" />
              <span className="home-continue__status-text">
                {message(notice)}
              </span>
            </p>
          ))}
          {campaign && !campaign.available ? (
            <p className="home-continue__status home-continue__status--bad">
              <TriangleAlert aria-hidden="true" />
              <span className="home-continue__status-text">
                {t("存档文件缺失或不可读取。")}
              </span>
            </p>
          ) : changes.length ? (
            <p className="home-continue__status home-continue__status--warn">
              <TriangleAlert aria-hidden="true" />
              <span className="home-continue__status-text">
                {t("发现 {0} 项配置变化", { 0: changes.length })}
                {changes
                  .map((item) => t(changeLabels[item.kind] || "配置变化"))
                  .slice(0, 3)
                  .join("、")}
              </span>
              <Button
                variant="link"
                onClick={() =>
                  openPage(
                    "campaigns",
                    campaign ? { campaignId: campaign.id } : undefined,
                  )
                }
              >
                {t("查看")}
              </Button>
            </p>
          ) : campaign ? (
            <p className="home-continue__status home-continue__status--ok">
              <Check aria-hidden="true" />
              <span className="home-continue__status-text">
                {t(
                  "配置选项暂无变化。尚未核对实际 Mod 文件；继续前会完整检查。",
                )}
              </span>
            </p>
          ) : save?.available ? null : (
            <p className="home-continue__status">
              <span className="home-continue__status-text">
                {t("绑定战役档案后可查看配置变化。")}
              </span>
            </p>
          )}
          <div className="home-continue__actions">
            {campaign || save?.available ? (
              <Button
                variant="gold-outline"
                icon={Play}
                disabled={
                  !canLaunch ||
                  !continueAvailable ||
                  loading ||
                  Boolean(campaignData?.error)
                }
                onClick={review}
              >
                {campaign ? t("检查并继续") : t("继续游戏")}
              </Button>
            ) : (
              <Button
                variant="gold-outline"
                icon={ArrowRight}
                aria-label={t("打开战役页")}
                onClick={() => openPage("campaigns")}
              >
                {t("战役档案")}
              </Button>
            )}
            <Button
              variant="link"
              aria-label={t("打开战役页")}
              onClick={() => openPage("campaigns")}
            >
              {t("战役档案")}
              <ArrowRight aria-hidden="true" size={14} />
            </Button>
          </div>
        </div>
      </section>

      <div className="home-grid">
        <section className="ui-card home-card" aria-labelledby="combo-title">
          <span className="home-card__eyebrow">{t("当前组合")}</span>
          <h2 className="home-card__title" id="combo-title" translate="no">
            <span translate="no">{active?.name || ""}</span>
          </h2>
          <p className="home-card__hint">
            {t("已启用 {0} 个模组 · {1} 个 DLC", {
              0: enabled.length,
              1: enabledDlc,
            })}
          </p>
          {problem ? (
            <p className="home-card__problem">
              <TriangleAlert aria-hidden="true" />
              {problem}
            </p>
          ) : null}
          <div className="home-card__foot">
            <Button
              variant="link"
              aria-label={t("打开模组页")}
              onClick={() => openPage("mods")}
            >
              {t("模组管理")}
              <ArrowRight aria-hidden="true" size={14} />
            </Button>
            <Button
              variant="link"
              aria-label={t("打开 DLC 页")}
              onClick={() => openPage("dlc")}
            >
              {t("DLC 管理")}
              <ArrowRight aria-hidden="true" size={14} />
            </Button>
          </div>
        </section>

        <section className="ui-card home-card" aria-labelledby="recent-title">
          <span className="home-card__eyebrow">{t("最近游玩")}</span>
          <h2 className="home-card__title" id="recent-title">
            <span translate="no">
              {session ? session.playsetName || active?.name : active?.name}
            </span>
          </h2>
          {session ? (
            <>
              <p className="home-card__hint">
                {t("{0} 开始", { 0: formatDate(session.startedAt) })}
              </p>
              <dl className="home-stats">
                <dt>{t("时长")}</dt>
                <dd>{clock(session.durationMs)}</dd>
                <dt translate="no">CPU</dt>
                <dd>
                  {t("平均 {0}% · 峰值 {1}%", {
                    0: session.cpuAveragePercent ?? "—",
                    1: session.cpuPeakPercent ?? "—",
                  })}
                </dd>
                <dt>{t("内存")}</dt>
                <dd>{t("峰值 {0}", { 0: gib(session.memoryPeakBytes) })}</dd>
              </dl>
            </>
          ) : (
            <p className="home-card__hint">{t("当前实例暂无游玩记录。")}</p>
          )}
          <div className="home-card__foot">
            <Button variant="link" onClick={() => openPage("performance")}>
              {t("查看游戏统计")}
              <ArrowRight aria-hidden="true" size={14} />
            </Button>
          </div>
        </section>

        <section
          className="ui-card home-card home-news"
          aria-labelledby="news-title"
        >
          <div className="home-news__head">
            <h2 className="home-news__title" id="news-title">
              {t("HOI4 官方公告")}
            </h2>
            <button
              type="button"
              className="ui-btn ui-btn--icon"
              aria-label={t("刷新新闻")}
              disabled={busy}
              onClick={() =>
                api
                  .getNews?.()
                  .then(setNews)
                  .catch(() => {})
              }
            >
              <RefreshCw aria-hidden="true" />
            </button>
          </div>
          {(news?.items || []).slice(0, 3).map((item) => (
            <button
              key={item.id || item.title}
              type="button"
              className="home-news__item"
              onClick={() => api.openNews?.(item.id)}
            >
              <span title={item.title} translate="no">
                {item.title}
              </span>
              <span className="home-news__date">
                {item.publishedAt || item.date
                  ? new Intl.DateTimeFormat(locale, {
                      month: "2-digit",
                      day: "2-digit",
                    }).format(new Date(item.publishedAt || item.date))
                  : ""}
              </span>
            </button>
          ))}
          {news?.error ? (
            <p className="home-card__hint">{message(news.error)}</p>
          ) : null}
          <div className="home-links">
            {[
              ["Steam 创意工坊", "workshop"],
              ["DLC 商店", "dlc"],
              ["官方社区", "community"],
              ["游戏支持", "support"],
            ].map(([label, key]) => (
              <button
                key={key}
                type="button"
                onClick={() => api.openLink?.(key)}
              >
                {t(label)}
                <ExternalLink aria-hidden="true" />
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
