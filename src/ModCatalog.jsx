import { useI18n, T } from "./i18n.jsx";
import React, { useEffect, useRef, useState } from "react";
import { useRememberedView } from "./view-state.js";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Search,
  Layers3,
  Download,
} from "lucide-react";
import PdxDownloads, { activePdxJob, usePdxDownloads } from "./PdxDownloads";
import PdxSubscriptions from "./PdxSubscriptions";
import { catalogCardState } from "./catalog-card.mjs";
import { pendingQuery, nextRequest } from "./catalog-search.mjs";
export default function ModCatalog({
  api,
  state,
  perform,
  busy,
  onState,
  Dialog,
}) {
  const { t, message, locale } = useI18n();
  const {
    downloads,
    setDownloads,
    error,
    kick: kickDownloads,
  } = usePdxDownloads(api, onState);
  const [authorization, setAuthorization] = useState("anonymous");
  const [subscriptions, setSubscriptions] = useState({
    accountId: null,
    items: [],
    loading: true,
  });
  useEffect(() => {
    let alive = true;
    api
      .getPdxSubscriptions()
      .then((next) => alive && setSubscriptions(next))
      .catch(
        () =>
          alive &&
          setSubscriptions({
            accountId: null,
            items: [],
            error: {
              message: "无法读取账号订阅，请刷新重试。",
            },
          }),
      );
    return () => {
      alive = false;
    };
  }, [api]);
  async function start(modId, revision) {
    await perform("pdx-download", async () => {
      const job = await api.downloadPdxMod({
        modId,
        ...(revision
          ? {
              revision,
            }
          : {}),
        authorization,
      });
      setDownloads((previous) => ({
        ...previous,
        job,
      }));
      // A new job starts the fast progress ticks immediately.
      kickDownloads();
    });
  }
  const [view, setView] = useRememberedView("mod-catalog", {
    query: "",
    sort: "best",
    page: 0,
  });
  const { query, sort, page } = view;
  const setQuery = (query) => setView({ query });
  // Round 39 measured a silent disagreement: searching "kaiser", then typing "rome" and
  // changing the sort issued a request for "kaiser" while the box showed "rome". The
  // box is what the user reads as "what I am looking at", so every re-query applies the
  // text that is currently visible (and a changed query resets the page).
  // The browser's search box holds the text being typed; only submitting it
  // (Enter or 搜索) changes the request, so typing does not fire a query per key.
  const [submitted, setSubmitted] = useState(query);
  const applyView = (patch) => {
    const next = nextRequest({ query, submitted, sort, page }, patch);
    setSubmitted(next.submitted);
    setView({
      sort: next.request.sort,
      page: next.request.page,
    });
    return next;
  };
  // True while the box holds text that has not been applied yet. Such a state has to be
  // visible: otherwise the results and the box disagree with no indication.
  const pending = pendingQuery(query, submitted);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const sequence = useRef(0);
  useEffect(() => {
    const current = ++sequence.current;
    const request = { query: submitted, sort, page };
    setLoading(true);
    api
      .searchModCatalog(request)
      .then((value) => {
        if (current === sequence.current) setResult(value);
      })
      .catch(() => {
        if (current === sequence.current)
          setResult({
            items: [],
            source: "unavailable",
            error: "暂时无法浏览模组，请稍后重试。",
            totalCount: 0,
            totalPages: 0,
          });
      })
      .finally(() => {
        if (current === sequence.current) setLoading(false);
      });
    return () => {
      sequence.current++;
    };
  }, [api, submitted, sort, page]);
  return (
    <div className="catalog-stack">
      <section className="panel catalog-panel" aria-busy={loading}>
        <form
          className="catalog-toolbar"
          onSubmit={(event) => {
            event.preventDefault();
            applyView({});
          }}
        >
          <div className="search-input">
            <Search size={16} />
            <input
              aria-label={t("搜索在线模组")}
              placeholder={t("搜索 Paradox 模组…")}
              value={query}
              maxLength={120}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          <select
            aria-label={t("在线模组排序")}
            value={sort}
            onChange={(event) => applyView({ sort: event.target.value })}
          >
            <option value="best">
              <T id={"热门作品"} />
            </option>
            <option value="recent">
              <T id={"最近更新"} />
            </option>
          </select>
          <button className="button primary" disabled={loading} type="submit">
            <T id={"搜索"} />
            <ArrowRight size={14} />
          </button>
          <button
            className="button subtle"
            type="button"
            disabled={busy}
            onClick={() => perform("open", () => api.openLink("workshop"))}
          >
            <T id={"Steam 创意工坊"} />
            <ExternalLink size={14} />
          </button>
        </form>
        {pending && !loading && (
          // The box holds text that was never applied. Without this the results and the
          // box disagree with no indication (test: round 39).
          <p className="inline-note catalog-pending-query" role="status">
            <T
              id={"按下回车或“搜索”才会用「{0}」重新搜索。"}
              values={[query.trim()]}
            />
          </p>
        )}
        {result?.source === "cache" && !loading && (
          <p className="panel-footnote">
            <T
              id={"显示本地缓存 · {0}"}
              values={[new Date(result.fetchedAt).toLocaleString(locale)]}
            />
          </p>
        )}
        {result?.error && !loading && (
          <p className="inline-note" role="status">
            {message(result.errorDiagnostic ?? result.error, result.error)}
          </p>
        )}
        {loading ? (
          <div className="catalog-empty" role="status">
            <T id={"正在浏览模组…"} />
          </div>
        ) : result?.items.length ? (
          <div className="catalog-grid">
            {result.items.map((item) => {
              const installed = state.mods.some(
                (mod) => mod.id === `pdx:${item.id}` && mod.available,
              );
              // The download panel sits below the whole grid: with many results it is
              // thousands of pixels below the card that was clicked, so the card has to
              // say that its own download is running (round 38 measured y≈2261 in a
              // 1000 px window). Every other card stays quiet.
              const card = catalogCardState(downloads.job, item.id, installed);
              return (
                <article
                  className={`catalog-card${card.active ? " is-downloading" : ""}`}
                  key={item.id}
                >
                  {item.thumbnailUrl && (
                    <img
                      className="catalog-cover"
                      src={item.thumbnailUrl}
                      alt={t("{0} 封面", { 0: item.name })}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      draggable={false}
                    />
                  )}
                  <div className="catalog-card-header">
                    <Layers3 size={23} />
                    <span>
                      {card.active
                        ? card.percent !== null
                          ? t("{0}% 已下载", { 0: card.percent })
                          : t("正在下载")
                        : installed
                          ? t("已安装")
                          : "Paradox Mods"}
                    </span>
                  </div>
                  <h3>{item.name}</h3>
                  <p className="catalog-author">
                    {item.author || t("社区作者")}
                    {item.requiredVersion ? ` · ${item.requiredVersion}` : ""}
                  </p>
                  <p className="catalog-description">
                    {item.description || t("作者未提供简介。")}
                  </p>
                  <button
                    className="button subtle"
                    disabled={
                      busy ||
                      card.active ||
                      activePdxJob(downloads.job) ||
                      downloads.job?.canResume ||
                      downloads.job?.canCancel ||
                      state.launchStatus?.running
                    }
                    onClick={() => start(item.id)}
                  >
                    <Download size={14} />
                    {t(card.labelKey)}
                  </button>
                  {card.active && card.percent !== null && (
                    <progress
                      className="catalog-card-progress"
                      max={100}
                      value={card.percent}
                      aria-label={t("{0} 下载进度", { 0: item.name })}
                    />
                  )}
                  <button
                    className="text-button"
                    disabled={
                      busy ||
                      !subscriptions.accountId ||
                      Boolean(subscriptions.error) ||
                      state.launchStatus?.running ||
                      subscriptions.items.some((sub) => sub.modId === item.id)
                    }
                    onClick={() =>
                      perform("pdx-subscribe", async () =>
                        setSubscriptions(
                          await api.subscribePdxMod({
                            modId: item.id,
                          }),
                        ),
                      )
                    }
                  >
                    {subscriptions.items.some((sub) => sub.modId === item.id)
                      ? t("账号已订阅")
                      : t("订阅到账号")}
                  </button>
                  <button
                    className="text-button"
                    disabled={busy}
                    onClick={() =>
                      perform("open", () => api.openModPage(`pdx:${item.id}`))
                    }
                  >
                    <T id={"查看模组"} />
                    <ExternalLink size={13} />
                  </button>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="catalog-empty">
            {result?.source === "unavailable"
              ? t("在线内容暂不可用，你仍可管理本地模组。")
              : t("没有找到符合条件的模组。")}
          </div>
        )}
        <div className="catalog-pagination">
          <span>
            {loading ? (
              // A stale "0 个结果 · 第 1 / 1 页" while the first page loads reads
              // like an empty catalog, so show the pending state instead.
              <T id={"正在浏览模组…"} />
            ) : (
              <T
                id={"{0} 个结果 · 第 {1} / {2} 页"}
                values={[
                  result?.totalCount ?? 0,
                  page + 1,
                  Math.max(1, result?.totalPages || 1),
                ]}
              />
            )}
          </span>
          <div>
            <button
              className="button subtle"
              aria-label={t("上一页模组")}
              disabled={loading || page === 0}
              onClick={() => applyView({ page: Math.max(0, page - 1) })}
            >
              <ChevronLeft size={16} />
            </button>
            <button
              className="button subtle"
              aria-label={t("下一页模组")}
              disabled={loading || page + 1 >= (result?.totalPages || 0)}
              onClick={() => applyView({ page: page + 1 })}
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </section>
      {/* Downloads and account subscriptions are reference panels; keeping them
          under the catalog means browsing opens without two screens of them. */}
      <PdxDownloads
        api={api}
        state={state}
        downloads={downloads}
        setDownloads={setDownloads}
        error={error}
        perform={perform}
        busy={busy}
        onState={onState}
        Dialog={Dialog}
        start={start}
        authorization={authorization}
        setAuthorization={setAuthorization}
      />
      <PdxSubscriptions
        api={api}
        subscriptions={subscriptions}
        setSubscriptions={setSubscriptions}
        perform={perform}
        busy={busy}
        state={state}
        Dialog={Dialog}
        start={start}
        downloading={
          activePdxJob(downloads.job) ||
          downloads.job?.canResume ||
          downloads.job?.canCancel
        }
      />
    </div>
  );
}
