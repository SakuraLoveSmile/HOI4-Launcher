import React, { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  Download,
  FolderOpen,
  GitBranch,
  KeyRound,
  LogOut,
  QrCode,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useI18n } from "./i18n.jsx";
import { createPoller } from "./polling.mjs";
import { useRememberedView } from "./view-state.js";
import { adoptIntoRepository, adoptionSummary } from "./repository-actions.mjs";
import Dialog from "./ui/Dialog.jsx";
import Progress from "./ui/Progress.jsx";
import "./launcher-downloads.css";

// 发现模组 · 启动器下载 (docs/mod-repository.md 4, 5, 7): the user's own Steam account
// downloads Workshop items straight from Steam's servers into the launcher's
// download library, with no Steam client. The main process owns the account, the
// queue and the library; this panel only shows them and sends the user's choices.

const ACTIVE_LOGIN = ["qr", "scanned", "code", "email", "confirm", "waiting", "saving"];
const LOGIN_FAILURES = {
  denied:
    "手机上拒绝了这次登录，或者 Steam 因为登录地点异常拦截了它。请改用账号密码和令牌验证码登录。",
  "invalid-password": "账号或密码不正确。",
  "rate-limited": "尝试次数太多，Steam 暂时不允许登录，请稍后再试。",
  "code-mismatch": "验证码不正确或已过期。",
  network: "无法连接 Steam，请检查网络或代理设置。",
  worker: "下载服务意外退出，请重试。",
  storage: "登录成功了，但登录信息没能保存，请重试。",
};
const UNAVAILABLE = {
  "not-found": "找不到这个物品",
  "other-game": "不是钢铁雄心4的物品",
  banned: "已被 Steam 封禁",
  "not-public": "不是公开物品",
  collection: "创意工坊合集",
  "no-content": "没有可下载的内容",
};
const STAGES = {
  connect: "正在连接 Steam",
  prepare: "正在准备",
  manifest: "正在读取文件清单",
  download: "正在下载",
  verify: "正在校验",
  install: "正在放入下载库",
};

function formatBytes(bytes, locale) {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return (
    new Intl.NumberFormat(locale, {
      maximumFractionDigits: unit < 2 ? 0 : 1,
    }).format(value) +
    " " +
    units[unit]
  );
}

function regionName(code, locale) {
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(code) || code;
  } catch {
    return code;
  }
}

function QrImage({ qr, label }) {
  return (
    <svg
      className="direct-qr"
      viewBox={`0 0 ${qr.size} ${qr.size}`}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
    >
      <rect width={qr.size} height={qr.size} fill="#fff" />
      <path d={qr.path} fill="#000" />
    </svg>
  );
}

export default function LauncherDownloads({ api, perform, busy, state, onState }) {
  const { t, message, locale } = useI18n();
  const supported = Boolean(api.getDirectState);
  const [view, setView] = useRememberedView("launcher-downloads", {
    open: true,
  });
  const [direct, setDirect] = useState(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState(null); // { accountName, password } before a password sign-in starts
  const [code, setCode] = useState("");
  const [lookupText, setLookupText] = useState("");
  const [lookup, setLookup] = useState(null);
  const [removing, setRemoving] = useState(null);
  const latest = useRef(null);
  latest.current = direct;
  const poller = useRef(null);

  const loginActive = ACTIVE_LOGIN.includes(direct?.login?.state);
  const jobsActive = Boolean(
    direct?.jobs?.some((job) => ["queued", "running"].includes(job.state)),
  );

  useEffect(() => {
    if (!supported) return;
    const instance = createPoller({
      run: async () => {
        try {
          setDirect(await api.getDirectState());
          setError("");
        } catch (failure) {
          setError(failure.message);
        }
      },
      activeDelay: 700,
      idleDelay: 10000,
      isActive: () => {
        const value = latest.current;
        return Boolean(
          ACTIVE_LOGIN.includes(value?.login?.state) ||
            value?.jobs?.some((job) => ["queued", "running"].includes(job.state)),
        );
      },
    });
    poller.current = instance;
    instance.start();
    return () => {
      instance.stop();
      poller.current = null;
    };
  }, [api, supported]);

  const account = direct?.account;
  const signedIn = Boolean(account && !account.expired);
  // Where Steam will think the sign-in comes from (section 2: a proxy abroad makes
  // the phone app block QR sign-ins).
  useEffect(() => {
    if (!supported || !direct || signedIn || direct.network) return;
    api.probeDirectNetwork?.().catch(() => {});
  }, [api, supported, direct, signedIn]);

  if (!supported) return null;

  async function run(task, success) {
    poller.current?.kick();
    const result = await perform("direct", task, success);
    poller.current?.kick();
    if (result?.revision !== undefined) setDirect(result);
    return result;
  }

  const login = direct?.login;
  const library = direct?.library;
  const items = library?.items || [];
  const jobs = [...(direct?.jobs || [])].reverse();
  const finished = jobs.some((job) => !["queued", "running"].includes(job.state));
  const country = direct?.network?.country;

  function startQr() {
    setForm(null);
    return run(() => api.startDirectLogin({ method: "qr" }));
  }
  async function submitPassword(event) {
    event.preventDefault();
    const input = { method: "password", ...form };
    // The password leaves the page with this request and is not kept here.
    setForm(null);
    await run(() => api.startDirectLogin(input));
  }
  async function submitCode(event) {
    event.preventDefault();
    const value = code.trim();
    setCode("");
    await run(() => api.submitDirectLoginCode(value));
  }
  async function find(event) {
    event.preventDefault();
    const result = await perform("direct-lookup", () =>
      api.lookupDirectItems(lookupText),
    );
    if (result) setLookup(result.items);
  }
  async function download(ids, force = false) {
    const result = await run(
      () => api.downloadDirectItems(ids, { force }),
      (value) =>
        value?.queued?.length
          ? t("已加入下载队列：{0} 个", { 0: value.queued.length })
          : t("没有需要下载的内容。"),
    );
    if (result && lookup) setLookup(null);
    return result;
  }
  async function adopt(id) {
    const result = await perform(
      "project-adopt",
      () => adoptIntoRepository(api, ["workshop:" + id]),
      (value) => adoptionSummary(t, message, value),
    );
    if (result?.state) onState?.(result.state);
  }

  function itemStatus(item) {
    if (!item.available) return t(UNAVAILABLE[item.reason] || "不能下载");
    if (item.downloading) return t("正在下载");
    if (item.upToDate) return t("下载库里已是最新版本");
    if (item.inLibrary) return t("下载库里的版本较旧");
    return item.size ? formatBytes(item.size, locale) : "";
  }

  function lookupRow(item, child = false) {
    return (
      <li key={item.id} className={child ? "direct-row is-child" : "direct-row"}>
        <div className="direct-row__main">
          <span className="direct-row__title">{item.title || item.id}</span>
          <span className="direct-row__meta" translate="no">
            {item.id}
          </span>
          <span className="direct-row__meta">{itemStatus(item)}</span>
        </div>
        {item.available && (
          <button
            type="button"
            className="ui-btn ui-btn--sm"
            disabled={busy || !signedIn || item.downloading || item.upToDate}
            onClick={() => download([item.id])}
          >
            <Download aria-hidden="true" size={14} />
            {item.inLibrary ? t("更新") : t("下载")}
          </button>
        )}
      </li>
    );
  }

  function jobLabel(job) {
    if (job.state === "queued") return t("等待下载");
    if (job.state === "done") return t("已完成");
    if (job.state === "cancelled") return t("已取消");
    if (job.state === "failed")
      return message(job.errorDiagnostic ?? job.error, job.error) || t("下载失败");
    return t(STAGES[job.stage] || "正在下载");
  }

  const header = (
    <button
      type="button"
      className="direct-panel__toggle"
      aria-expanded={view.open}
      onClick={() => setView({ open: !view.open })}
    >
      <span className="direct-panel__title">{t("启动器下载")}</span>
      <span className="direct-panel__summary">
        {signedIn
          ? t("已登录：{0}", { 0: account.accountName })
          : t("未登录")}
        {" · "}
        {t("下载库 {0} 个模组", { 0: items.length })}
        {jobsActive ? " · " + t("正在下载") : ""}
      </span>
      <ChevronDown
        aria-hidden="true"
        size={16}
        className={view.open ? "is-open" : ""}
      />
    </button>
  );

  return (
    <section className="panel direct-panel" aria-label={t("启动器下载")}>
      {header}
      {view.open && (
        <div className="direct-panel__body">
          <p className="section-description">
            {t(
              "用你自己的 Steam 账号直接从 Steam 服务器下载创意工坊模组，不需要打开 Steam 客户端。下载的模组放在启动器的下载库里，想修改哪个就把它收入模组仓库。",
            )}
          </p>
          {message(error) && (
            <p className="inline-note" role="alert">
              {message(error)}
            </p>
          )}

          {/* Account (section 4) */}
          <div className="direct-account">
            {signedIn ? (
              <>
                <div className="direct-account__line">
                  <span>{t("已登录 Steam 账号：{0}", { 0: account.accountName })}</span>
                  <button
                    type="button"
                    className="ui-btn ui-btn--sm"
                    disabled={busy || jobsActive}
                    onClick={() => run(() => api.logoutDirect(), "已退出登录")}
                  >
                    <LogOut aria-hidden="true" size={14} />
                    {t("退出登录")}
                  </button>
                </div>
                {account.access === "denied" && (
                  <p className="inline-note" role="alert">
                    {t(
                      "这个账号没有钢铁雄心4，Steam 不允许它下载钢四的创意工坊内容。",
                    )}
                  </p>
                )}
                {!account.persistent && (
                  <p className="section-description">
                    {t("系统不支持加密保存，这次登录只在启动器本次运行期间有效。")}
                  </p>
                )}
              </>
            ) : (
              <>
                {account?.expired && (
                  <p className="inline-note" role="status">
                    {t("登录已失效，请重新登录。")}
                  </p>
                )}
                {!loginActive && !form && (
                  <div className="direct-account__line">
                    <span>{t("登录 Steam 账号后才能下载。")}</span>
                    <span className="direct-account__actions">
                      <button
                        type="button"
                        className="ui-btn ui-btn--sm ui-btn--gold-outline"
                        disabled={busy || jobsActive}
                        onClick={startQr}
                      >
                        <QrCode aria-hidden="true" size={14} />
                        {t("扫码登录")}
                      </button>
                      <button
                        type="button"
                        className="ui-btn ui-btn--sm"
                        disabled={busy || jobsActive}
                        onClick={() => setForm({ accountName: "", password: "" })}
                      >
                        <KeyRound aria-hidden="true" size={14} />
                        {t("账号密码登录")}
                      </button>
                    </span>
                  </div>
                )}
                {country && !loginActive && (
                  <p className="section-description">
                    {t(
                      "Steam 会把这次登录识别为来自{0}。如果你不在那里，手机 App 可能拦截扫码登录，请改用账号密码和令牌验证码。",
                      { 0: regionName(country, locale) },
                    )}
                  </p>
                )}
                {form && (
                  <form className="direct-form" onSubmit={submitPassword}>
                    <label>
                      {t("Steam 账号")}
                      <input
                        autoComplete="username"
                        value={form.accountName}
                        maxLength={64}
                        required
                        onChange={(event) =>
                          setForm({ ...form, accountName: event.target.value })
                        }
                      />
                    </label>
                    <label>
                      {t("密码")}
                      <input
                        type="password"
                        autoComplete="current-password"
                        value={form.password}
                        maxLength={256}
                        required
                        onChange={(event) =>
                          setForm({ ...form, password: event.target.value })
                        }
                      />
                    </label>
                    <p className="section-description">
                      {t("密码只用于这次登录，启动器不会保存它。")}
                    </p>
                    <div className="direct-form__actions">
                      <button
                        type="button"
                        className="ui-btn ui-btn--sm"
                        onClick={() => setForm(null)}
                      >
                        {t("取消")}
                      </button>
                      <button
                        type="submit"
                        className="ui-btn ui-btn--sm ui-btn--gold"
                        disabled={busy || !form.accountName.trim() || !form.password}
                      >
                        {t("登录")}
                      </button>
                    </div>
                  </form>
                )}
                {login && (
                  <div className="direct-login" role="status" aria-live="polite">
                    {login.state === "qr" && login.qr && (
                      <>
                        <QrImage qr={login.qr} label={t("Steam 登录二维码")} />
                        <p>{t("用 Steam 手机 App 扫描二维码，然后在手机上确认登录。")}</p>
                      </>
                    )}
                    {login.state === "scanned" && (
                      <p>{t("已扫描，请在手机上确认登录。")}</p>
                    )}
                    {["code", "email", "confirm"].includes(login.state) && (
                      <form className="direct-form" onSubmit={submitCode}>
                        <p>
                          {t(
                            login.state === "email"
                              ? "请输入 Steam 发到你邮箱的验证码。"
                              : login.state === "confirm"
                                ? "请在 Steam 手机 App 里确认这次登录，或输入令牌验证码。"
                                : "请输入 Steam 手机令牌里的验证码。",
                          )}
                        </p>
                        <label>
                          {t("验证码")}
                          <input
                            autoComplete="one-time-code"
                            value={code}
                            maxLength={16}
                            onChange={(event) => setCode(event.target.value)}
                          />
                        </label>
                        <div className="direct-form__actions">
                          <button
                            type="submit"
                            className="ui-btn ui-btn--sm ui-btn--gold"
                            disabled={busy || !code.trim()}
                          >
                            {t("提交")}
                          </button>
                        </div>
                      </form>
                    )}
                    {["waiting", "saving"].includes(login.state) && (
                      <p>{t("正在登录…")}</p>
                    )}
                    {login.state === "expired" && (
                      <p>{t("二维码已过期，请重新获取。")}</p>
                    )}
                    {login.state === "failed" && (
                      <p className="inline-note" role="alert">
                        {t(LOGIN_FAILURES[login.reason] || LOGIN_FAILURES.network)}
                      </p>
                    )}
                    <div className="direct-form__actions">
                      {loginActive ? (
                        <button
                          type="button"
                          className="ui-btn ui-btn--sm"
                          onClick={() => run(() => api.cancelDirectLogin())}
                        >
                          <X aria-hidden="true" size={14} />
                          {t("取消登录")}
                        </button>
                      ) : (
                        login.kind === "qr" && (
                          <button
                            type="button"
                            className="ui-btn ui-btn--sm"
                            disabled={busy}
                            onClick={startQr}
                          >
                            <RefreshCw aria-hidden="true" size={14} />
                            {t("重新获取二维码")}
                          </button>
                        )
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Links or IDs (5.2) */}
          <form className="direct-lookup" onSubmit={find}>
            <Search aria-hidden="true" size={16} />
            <input
              aria-label={t("创意工坊链接或物品 ID")}
              placeholder={t("粘贴创意工坊链接或物品 ID，可以一次粘贴多个")}
              value={lookupText}
              maxLength={20000}
              onChange={(event) => setLookupText(event.target.value)}
            />
            <button
              type="submit"
              className="ui-btn ui-btn--sm"
              disabled={busy || !lookupText.trim()}
            >
              {t("查找")}
            </button>
          </form>
          {lookup && (
            <div className="direct-results">
              {!signedIn && (
                <p className="section-description">{t("登录 Steam 账号后才能下载。")}</p>
              )}
              <ul role="list">
                {lookup.map((item) =>
                  item.children ? (
                    <li key={item.id} className="direct-collection">
                      <div className="direct-row">
                        <div className="direct-row__main">
                          <span className="direct-row__title">
                            {item.title || item.id}
                          </span>
                          <span className="direct-row__meta">
                            {t("合集 · {0} 个物品", { 0: item.children.length })}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="ui-btn ui-btn--sm"
                          disabled={
                            busy ||
                            !signedIn ||
                            !item.children.some(
                              (child) => child.available && !child.upToDate,
                            )
                          }
                          onClick={() =>
                            download(
                              item.children
                                .filter((child) => child.available && !child.upToDate)
                                .map((child) => child.id),
                            )
                          }
                        >
                          <Download aria-hidden="true" size={14} />
                          {t("全部下载")}
                        </button>
                      </div>
                      <ul role="list">{item.children.map((child) => lookupRow(child, true))}</ul>
                    </li>
                  ) : (
                    lookupRow(item)
                  ),
                )}
              </ul>
            </div>
          )}

          {/* Queue (5.2) */}
          {jobs.length > 0 && (
            <div className="direct-jobs">
              <div className="direct-section-head">
                <h3>{t("下载队列")}</h3>
                {finished && (
                  <button
                    type="button"
                    className="ui-btn ui-btn--sm ui-btn--link"
                    disabled={busy}
                    onClick={() => run(() => api.clearDirectJobs())}
                  >
                    {t("清除已结束的任务")}
                  </button>
                )}
              </div>
              <ul role="list">
                {jobs.map((job) => (
                  <li key={job.id} className="direct-row">
                    <div className="direct-row__main">
                      <span className="direct-row__title">{job.title}</span>
                      <span
                        className={
                          job.state === "failed"
                            ? "direct-row__meta is-bad"
                            : "direct-row__meta"
                        }
                      >
                        {jobLabel(job)}
                        {job.state === "running" && job.speed
                          ? " · " + formatBytes(job.speed, locale) + "/s"
                          : ""}
                      </span>
                      {job.state === "running" && job.total > 0 && (
                        <Progress
                          value={job.done / job.total}
                          label={
                            formatBytes(job.done, locale) +
                            " / " +
                            formatBytes(job.total, locale)
                          }
                        />
                      )}
                    </div>
                    {["queued", "running"].includes(job.state) && (
                      <button
                        type="button"
                        className="ui-btn ui-btn--sm"
                        disabled={job.stage === "install"}
                        onClick={() => run(() => api.cancelDirectDownload(job.id))}
                      >
                        <X aria-hidden="true" size={14} />
                        {t("取消")}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Library (5.1, 5.4) */}
          <div className="direct-library">
            <div className="direct-section-head">
              <h3>{t("下载库")}</h3>
              <span className="direct-row__meta">
                {t("{0} 个模组 · {1}", {
                  0: items.length,
                  1: formatBytes(library?.bytes || 0, locale),
                })}
              </span>
              <span className="direct-section-actions">
                <button
                  type="button"
                  className="ui-btn ui-btn--sm"
                  disabled={busy || !items.length}
                  onClick={() =>
                    run(() => api.checkDirectUpdates(), "已检查下载库更新")
                  }
                >
                  <RefreshCw aria-hidden="true" size={14} />
                  {t("检查更新")}
                </button>
                <button
                  type="button"
                  className="ui-btn ui-btn--sm"
                  disabled={busy}
                  onClick={() => run(() => api.openDirectLibrary(null))}
                >
                  <FolderOpen aria-hidden="true" size={14} />
                  {t("打开文件夹")}
                </button>
              </span>
            </div>
            {message(library?.error) && (
              <p className="inline-note" role="alert">
                {message(library.error)}
              </p>
            )}
            {items.length === 0 ? (
              <p className="section-description">
                {t("下载库还是空的。粘贴创意工坊链接就可以下载。")}
              </p>
            ) : (
              <ul role="list">
                {items.map((item) => (
                  <li key={item.id} className="direct-row">
                    <div className="direct-row__main">
                      <span className="direct-row__title">{item.title || item.id}</span>
                      <span className="direct-row__meta" translate="no">
                        {item.id}
                      </span>
                      <span className="direct-row__meta">
                        {formatBytes(item.bytes, locale)}
                      </span>
                      {item.update?.manifestId && (
                        <span className="ui-pill ui-pill--warn">{t("有新版本")}</span>
                      )}
                      {item.update?.unavailable && (
                        <span className="ui-pill ui-pill--dim">
                          {t("创意工坊上已不可用")}
                        </span>
                      )}
                    </div>
                    <span className="direct-row__actions">
                      {item.update?.manifestId && (
                        <button
                          type="button"
                          className="ui-btn ui-btn--sm ui-btn--gold-outline"
                          disabled={busy || !signedIn || item.downloading}
                          onClick={() => download([item.id])}
                        >
                          <Download aria-hidden="true" size={14} />
                          {t("更新")}
                        </button>
                      )}
                      <button
                        type="button"
                        className="ui-btn ui-btn--sm"
                        disabled={busy || item.downloading || !api.adoptMods}
                        title={t("复制一份到模组仓库，之后可以随意修改")}
                        onClick={() => adopt(item.id)}
                      >
                        <GitBranch aria-hidden="true" size={14} />
                        {t("收入仓库")}
                      </button>
                      <button
                        type="button"
                        className="ui-btn ui-btn--sm ui-btn--icon-sm"
                        aria-label={t("打开文件夹")}
                        title={t("打开文件夹")}
                        disabled={busy}
                        onClick={() => run(() => api.openDirectLibrary(item.id))}
                      >
                        <FolderOpen aria-hidden="true" size={14} />
                      </button>
                      <button
                        type="button"
                        className="ui-btn ui-btn--sm ui-btn--icon-sm"
                        aria-label={t("从下载库移除")}
                        title={t("从下载库移除")}
                        disabled={busy || item.downloading}
                        onClick={() => setRemoving(item)}
                      >
                        <Trash2 aria-hidden="true" size={14} />
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
      {removing && (
        <Dialog title={t("从下载库移除")} onClose={() => setRemoving(null)}>
          <p className="modal-description">
            {t(
              "会删除下载库里的“{0}”。已经收入模组仓库的副本不受影响；播放集里的这个模组会改用 Steam 里的版本（如果有）。",
              { 0: removing.title || removing.id },
            )}
          </p>
          <div className="modal-actions">
            <button
              type="button"
              className="button subtle"
              onClick={() => setRemoving(null)}
            >
              {t("取消")}
            </button>
            <button
              type="button"
              className="button danger"
              disabled={busy}
              onClick={async () => {
                const item = removing;
                setRemoving(null);
                await run(() => api.removeDirectItems([item.id]), "已从下载库移除");
                if (state) onState?.(await api.getState());
              }}
            >
              {t("移除")}
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
