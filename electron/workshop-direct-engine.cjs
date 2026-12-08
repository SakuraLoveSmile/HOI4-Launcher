"use strict";

// The Steam side of "launcher download" (docs/mod-repository.md 3–5). Runs inside
// the direct-download utility process: it signs in with the user's own account,
// asks Steam for manifest request codes and the depot key, and fetches CDN chunks
// in parallel into a staging directory the main process chose. It never decides
// where the library is and never touches the Steam client's files.
const fs = require("node:fs/promises");
const { createReadStream } = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const depot = require("./workshop-depot.cjs");
const http = require("./workshop-http.cjs");

const { APP_ID, WORKSHOP_DEPOT_ID: DEPOT_ID } = depot;
const WEBAPI = "https://api.steampowered.com";
const MACHINE_NAME = "IRONCLAD";
const LOGIN_TIMEOUT_MS = 10 * 60 * 1000;
const CONNECT_TIMEOUT_MS = 45000;
const CHUNK_ATTEMPTS = 4;
const PROGRESS_INTERVAL_MS = 250;

class DirectError extends Error {
  constructor(message, code = "DIRECT_FAILED", extra = {}) {
    super(message);
    this.code = code;
    Object.assign(this, extra);
  }
}
const problem = (message, code, extra) => new DirectError(message, code, extra);

function eresultName(steamSession, value) {
  return steamSession?.EResult?.[value] || String(value ?? "");
}

function createDirectEngine({
  steamUser = () => require("steam-user"),
  steamSession = () => require("steam-session"),
  createAuthTransport = defaultAuthTransport,
  emit = () => {},
  httpRequest = http.request,
  now = Date.now,
  // Tests point the CDN path at an app anonymous accounts may read; production is HOI4.
  appId = APP_ID,
  depotId = DEPOT_ID,
  freeSpace = diskFreeSpace,
} = {}) {
  const SteamUserClass = () => steamUser();
  const session = () => steamSession();
  let config = { proxyUrl: "", concurrency: 8, logonId: 0 };
  let agents = http.createAgents({ proxyUrl: "", maxSockets: 16 });
  // What the current agents were built with; a change waits until no job uses them.
  let agentsKey = "|8";
  let client = null;
  let account = null;
  let connecting = null;
  let login = null;
  const jobs = new Map();

  function configure(input = {}) {
    const proxyUrl =
      typeof input.proxyUrl === "string" ? input.proxyUrl.trim() : "";
    http.parseProxy(proxyUrl);
    const concurrency = Number.isSafeInteger(input.concurrency)
      ? Math.min(16, Math.max(2, input.concurrency))
      : config.concurrency;
    const logonId =
      Number.isSafeInteger(input.logonId) &&
      input.logonId >= 0 &&
      input.logonId <= 0xffffffff
        ? input.logonId
        : config.logonId;
    const key = `${proxyUrl}|${concurrency}`;
    if (key !== agentsKey && !jobs.size) {
      agents.destroy();
      agents = http.createAgents({
        proxyUrl,
        maxSockets: Math.max(16, concurrency * 2),
      });
      agentsKey = key;
    }
    config = { proxyUrl, concurrency, logonId };
    return { ...config, proxyUrl: proxyUrl ? "set" : "" };
  }

  // ---- Web API (no credentials) ----------------------------------------------------------
  async function webApi(pathname, form) {
    const bytes = await httpRequest(WEBAPI + pathname, {
      agents,
      method: "POST",
      form,
      timeoutMs: 30000,
      maxBytes: 8 * 1024 * 1024,
    });
    try {
      return JSON.parse(bytes.toString("utf8"));
    } catch {
      throw problem("Steam 返回了无法识别的数据。", "DIRECT_BAD_RESPONSE");
    }
  }

  function normalizeDetails(raw) {
    const id =
      typeof raw?.publishedfileid === "string" ? raw.publishedfileid : "";
    if (!/^\d{1,20}$/.test(id)) return null;
    if (raw.result !== 1) return { id, available: false, reason: "not-found" };
    const consumerApp = Number(raw.consumer_app_id);
    const manifestId =
      typeof raw.hcontent_file === "string" &&
      /^\d{1,20}$/.test(raw.hcontent_file)
        ? raw.hcontent_file
        : null;
    const size = Number(raw.file_size);
    const updatedAt = Number(raw.time_updated);
    const banned = raw.banned === true || raw.banned === 1;
    const visibility = Number(raw.visibility);
    const tags = Array.isArray(raw.tags)
      ? raw.tags
          .map((tag) =>
            typeof tag?.tag === "string" ? tag.tag.slice(0, 64) : null,
          )
          .filter(Boolean)
          .slice(0, 32)
      : [];
    let reason = null;
    if (consumerApp !== APP_ID) reason = "other-game";
    else if (banned) reason = "banned";
    else if (visibility !== 0) reason = "not-public";
    else if (Number(raw.file_type) === 2 || raw.file_type === "2")
      reason = "collection";
    else if (!manifestId || manifestId === "0") reason = "no-content";
    return {
      id,
      available: reason === null,
      reason,
      title: typeof raw.title === "string" ? raw.title.slice(0, 256) : "",
      manifestId,
      size: Number.isSafeInteger(size) && size >= 0 ? size : null,
      updatedAt:
        Number.isSafeInteger(updatedAt) && updatedAt > 0 ? updatedAt : null,
      preview:
        typeof raw.preview_url === "string" &&
        /^https:\/\//.test(raw.preview_url)
          ? raw.preview_url.slice(0, 2048)
          : "",
      tags,
    };
  }

  async function details(ids) {
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.length > 500 ||
      ids.some((id) => typeof id !== "string" || !/^\d{1,20}$/.test(id))
    )
      throw problem("工坊物品 ID 无效。", "DIRECT_INVALID");
    const results = [];
    for (let start = 0; start < ids.length; start += 100) {
      const slice = ids.slice(start, start + 100);
      const form = { itemcount: String(slice.length) };
      slice.forEach((id, index) => (form[`publishedfileids[${index}]`] = id));
      const json = await webApi(
        "/ISteamRemoteStorage/GetPublishedFileDetails/v1/",
        form,
      );
      const list = json?.response?.publishedfiledetails;
      if (!Array.isArray(list))
        throw problem(
          "Steam 返回了无法识别的物品信息。",
          "DIRECT_BAD_RESPONSE",
        );
      for (const raw of list) {
        const item = normalizeDetails(raw);
        if (item) results.push(item);
      }
    }
    return results;
  }

  // A collection's children, in Steam's order. Non-collections return null.
  async function collection(id) {
    if (typeof id !== "string" || !/^\d{1,20}$/.test(id))
      throw problem("工坊物品 ID 无效。", "DIRECT_INVALID");
    const json = await webApi("/ISteamRemoteStorage/GetCollectionDetails/v1/", {
      collectioncount: "1",
      "publishedfileids[0]": id,
    });
    const entry = json?.response?.collectiondetails?.[0];
    if (!entry || entry.result !== 1 || !Array.isArray(entry.children))
      return null;
    return entry.children
      .filter(
        (child) =>
          Number(child?.filetype) === 0 &&
          /^\d{1,20}$/.test(String(child?.publishedfileid || "")),
      )
      .sort((a, b) => Number(a.sortorder) - Number(b.sortorder))
      .map((child) => String(child.publishedfileid))
      .slice(0, depot.LIMITS.batchItems);
  }

  // ---- Steam connections -------------------------------------------------------------------
  function newClient() {
    const SteamUser = SteamUserClass();
    return new SteamUser({
      autoRelogin: false,
      dataDirectory: null,
      enablePicsCache: false,
      // Only `:443` WebSocket CMs are reachable from restrictive networks (measured
      // 2026-12-07: 27017-27025 were reset), so always stay on them.
      webCompatibilityMode: true,
      // Let Steam rotate the ~200-day refresh token; the main process re-saves it.
      renewRefreshTokens: true,
      ...(config.proxyUrl ? { httpProxy: config.proxyUrl } : {}),
    });
  }

  function waitForLogon(steam, ms) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup();
        reject(
          problem("连接 Steam 超时，请检查网络或代理设置。", "DIRECT_NETWORK"),
        );
      }, ms);
      const onLoggedOn = (details) => {
        cleanup();
        resolve(details || {});
      };
      const onError = (error) => {
        cleanup();
        reject(error);
      };
      const cleanup = () => {
        clearTimeout(timer);
        steam.removeListener("loggedOn", onLoggedOn);
        steam.removeListener("error", onError);
      };
      steam.once("loggedOn", onLoggedOn);
      steam.once("error", onError);
    });
  }

  // Anonymous logon only, to learn which country Steam attributes this network to.
  // A QR approval is blocked by the phone when that differs from the phone's own
  // location (measured: proxy exit SG vs phone CN).
  async function probe() {
    const steam = newClient();
    try {
      steam.logOn({ anonymous: true });
      const details = await waitForLogon(steam, CONNECT_TIMEOUT_MS);
      return {
        country:
          typeof details.ip_country_code === "string" &&
          /^[A-Z]{2}$/.test(details.ip_country_code)
            ? details.ip_country_code
            : null,
      };
    } catch (error) {
      throw networkError(error);
    } finally {
      try {
        steam.logOff();
      } catch {}
    }
  }

  function networkError(error) {
    if (error instanceof DirectError) return error;
    if (error instanceof http.HttpError)
      return problem(error.message, "DIRECT_NETWORK", {
        diagnostic: error.diagnostic,
      });
    return problem("无法连接 Steam，请检查网络或代理设置。", "DIRECT_NETWORK");
  }

  async function connect({ refreshToken } = {}) {
    if (
      typeof refreshToken !== "string" ||
      refreshToken.length < 20 ||
      refreshToken.length > 4096
    )
      throw problem("登录凭据无效，请重新登录。", "DIRECT_TOKEN_INVALID");
    if (client && account) return { ...account };
    if (connecting) return connecting;
    connecting = (async () => {
      const steam = newClient();
      steam.on("error", () => {});
      try {
        steam.logOn({
          refreshToken,
          machineName: MACHINE_NAME,
          logonID: config.logonId || undefined,
        });
        const details = await waitForLogon(steam, CONNECT_TIMEOUT_MS);
        client = steam;
        account = {
          steamId: steam.steamID
            ? String(steam.steamID.getSteamID64?.() ?? steam.steamID)
            : null,
          country:
            typeof details.ip_country_code === "string"
              ? details.ip_country_code
              : null,
        };
        steam.removeAllListeners("error");
        steam.on("error", (error) => dropClient(steam, error));
        steam.on("disconnected", () => dropClient(steam, null));
        steam.on("refreshToken", (token) => {
          if (
            client === steam &&
            typeof token === "string" &&
            token.length >= 20 &&
            token.length <= 4096
          )
            emit({ event: "token", refreshToken: token });
        });
        return { ...account };
      } catch (error) {
        try {
          steam.logOff();
        } catch {}
        const name = eresultName(session(), error?.eresult);
        if (
          [
            "InvalidPassword",
            "AccessDenied",
            "Expired",
            "InvalidSignature",
            "Revoked",
          ].includes(name)
        )
          throw problem(
            "登录已失效，请重新登录 Steam 账号。",
            "DIRECT_TOKEN_INVALID",
          );
        if (name === "RateLimitExceeded")
          throw problem(
            "Steam 暂时限制了登录次数，请过几分钟再试。",
            "DIRECT_RATE_LIMITED",
          );
        throw networkError(error);
      } finally {
        connecting = null;
      }
    })();
    return connecting;
  }

  function dropClient(steam, error) {
    if (client !== steam) return;
    client = null;
    account = null;
    emit({
      event: "session",
      state: "disconnected",
      reason: error
        ? eresultName(session(), error.eresult) || "error"
        : "network",
    });
  }

  function disconnect() {
    const steam = client;
    client = null;
    account = null;
    try {
      steam?.logOff();
    } catch {}
    return { connected: false };
  }

  function status() {
    return {
      connected: !!client,
      account: account ? { ...account } : null,
      login: login
        ? { id: login.id, kind: login.kind, state: login.state }
        : null,
      jobs: [...jobs.keys()],
    };
  }

  // ---- sign-in ------------------------------------------------------------------------------
  function newLogin(kind) {
    cancelLogin();
    const { LoginSession, EAuthTokenPlatformType } = session();
    const transport = createAuthTransport({ proxyUrl: config.proxyUrl });
    const loginSession = new LoginSession(EAuthTokenPlatformType.SteamClient, {
      ...(transport ? { transport } : {}),
      ...(config.proxyUrl ? { httpProxy: config.proxyUrl } : {}),
      machineFriendlyName: MACHINE_NAME,
    });
    loginSession.loginTimeout = LOGIN_TIMEOUT_MS;
    const current = {
      id: crypto.randomUUID(),
      kind,
      state: "starting",
      session: loginSession,
    };
    login = current;
    const report = (state, extra = {}) => {
      if (login !== current) return;
      current.state = state;
      emit({ event: "login", loginId: current.id, kind, state, ...extra });
    };
    loginSession.on("debug", (message, data) => {
      // steam-session reads rotated QR challenges but does not surface them.
      if (
        message === "poll response" &&
        typeof data?.newChallengeUrl === "string" &&
        data.newChallengeUrl
      )
        report("qr", { challengeUrl: data.newChallengeUrl });
    });
    loginSession.on("remoteInteraction", () => report("scanned"));
    loginSession.on("authenticated", () => {
      const refreshToken = loginSession.refreshToken;
      const accountName =
        typeof loginSession.accountName === "string"
          ? loginSession.accountName.slice(0, 64)
          : "";
      report("authenticated", { refreshToken, accountName });
      if (login === current) login = null;
    });
    loginSession.on("timeout", () => {
      report("expired");
      if (login === current) login = null;
    });
    loginSession.on("error", (error) => {
      const name = eresultName(session(), error?.eresult);
      // FileNotFound after a scan means the phone denied or blocked the request
      // (the location check does this when the network exits abroad).
      report("failed", {
        reason:
          name === "FileNotFound"
            ? "denied"
            : name === "InvalidPassword"
              ? "invalid-password"
              : name === "RateLimitExceeded" ||
                  name === "AccountLoginDeniedThrottle"
                ? "rate-limited"
                : name === "TwoFactorCodeMismatch" ||
                    name === "InvalidLoginAuthCode"
                  ? "code-mismatch"
                  : "network",
      });
      if (login === current) login = null;
    });
    return current;
  }

  async function startQr() {
    const current = newLogin("qr");
    try {
      const started = await current.session.startWithQR();
      if (typeof started?.qrChallengeUrl !== "string")
        throw problem("Steam 没有返回二维码。", "DIRECT_BAD_RESPONSE");
      current.state = "qr";
      return { loginId: current.id, challengeUrl: started.qrChallengeUrl };
    } catch (error) {
      if (login === current) login = null;
      throw loginError(error);
    }
  }

  function loginError(error) {
    if (error instanceof DirectError) return error;
    const name = eresultName(session(), error?.eresult);
    if (name === "InvalidPassword")
      return problem("账号或密码不正确。", "DIRECT_LOGIN_INVALID");
    if (name === "RateLimitExceeded" || name === "AccountLoginDeniedThrottle")
      return problem(
        "Steam 暂时限制了登录次数，请过几分钟再试。",
        "DIRECT_RATE_LIMITED",
      );
    if (name === "TwoFactorCodeMismatch" || name === "InvalidLoginAuthCode")
      return problem(
        "验证码不正确或已过期，请输入新的验证码。",
        "DIRECT_CODE_MISMATCH",
      );
    return networkError(error);
  }

  async function startCredentials({ accountName, password, code } = {}) {
    if (
      typeof accountName !== "string" ||
      !accountName.trim() ||
      accountName.length > 64
    )
      throw problem("请填写 Steam 账号名。", "DIRECT_INVALID");
    if (typeof password !== "string" || !password || password.length > 256)
      throw problem("请填写密码。", "DIRECT_INVALID");
    const guard = typeof code === "string" ? code.trim().toUpperCase() : "";
    if (guard && !/^[A-Z0-9]{5}$/.test(guard))
      throw problem("验证码是 5 位字母或数字。", "DIRECT_INVALID");
    const current = newLogin("password");
    const { ESessionPersistence, EAuthSessionGuardType } = session();
    try {
      const result = await current.session.startWithCredentials({
        accountName: accountName.trim(),
        password,
        persistence: ESessionPersistence.Persistent,
        ...(guard ? { steamGuardCode: guard } : {}),
      });
      if (!result?.actionRequired) {
        current.state = "waiting";
        return { loginId: current.id, next: "wait" };
      }
      const types = (result.validActions || []).map((action) => action.type);
      const next = types.includes(EAuthSessionGuardType.DeviceCode)
        ? "code"
        : types.includes(EAuthSessionGuardType.EmailCode)
          ? "email"
          : types.includes(EAuthSessionGuardType.DeviceConfirmation)
            ? "confirm"
            : "unsupported";
      current.state = next;
      return { loginId: current.id, next };
    } catch (error) {
      if (login === current) login = null;
      throw loginError(error);
    }
  }

  async function submitCode({ loginId, code } = {}) {
    if (!login || login.id !== loginId)
      throw problem("登录已结束，请重新开始。", "DIRECT_LOGIN_GONE");
    const guard = typeof code === "string" ? code.trim().toUpperCase() : "";
    if (!/^[A-Z0-9]{5}$/.test(guard))
      throw problem("验证码是 5 位字母或数字。", "DIRECT_INVALID");
    try {
      await login.session.submitSteamGuardCode(guard);
      login.state = "waiting";
      return { loginId, next: "wait" };
    } catch (error) {
      throw loginError(error);
    }
  }

  function cancelLogin() {
    const current = login;
    login = null;
    try {
      current?.session.cancelLoginAttempt();
    } catch {}
    return { cancelled: !!current };
  }

  // ---- downloads ----------------------------------------------------------------------------
  function requireClient() {
    if (!client)
      throw problem("Steam 账号未连接，请先登录。", "DIRECT_NOT_CONNECTED");
    return client;
  }

  async function steamCall(label, action) {
    try {
      return await action();
    } catch (error) {
      const name = eresultName(session(), error?.eresult);
      if (name === "AccessDenied")
        throw problem(
          `Steam 拒绝了${label}请求。请确认这个账号拥有《钢铁雄心 IV》。`,
          "DIRECT_ACCESS_DENIED",
        );
      if (name === "RateLimitExceeded")
        throw problem(
          "Steam 暂时限制了请求次数，请稍后再试。",
          "DIRECT_RATE_LIMITED",
        );
      if (/timed out/i.test(error?.message || ""))
        throw problem(`获取${label}超时，请检查网络后重试。`, "DIRECT_NETWORK");
      throw problem(
        name
          ? `获取${label}失败（${name}）。`
          : `获取${label}失败，请检查网络后重试。`,
        "DIRECT_FAILED",
      );
    }
  }

  async function download({
    jobId,
    itemId,
    manifestId,
    stagingDir,
    requireDescriptor = true,
  } = {}) {
    if (typeof jobId !== "string" || !/^[a-f0-9-]{36}$/.test(jobId))
      throw problem("下载任务无效。", "DIRECT_INVALID");
    if (typeof itemId !== "string" || !/^\d{1,20}$/.test(itemId))
      throw problem("工坊物品 ID 无效。", "DIRECT_INVALID");
    if (
      typeof manifestId !== "string" ||
      !/^\d{1,20}$/.test(manifestId) ||
      manifestId === "0"
    )
      throw problem("工坊清单 ID 无效。", "DIRECT_INVALID");
    if (typeof stagingDir !== "string" || !path.isAbsolute(stagingDir))
      throw problem("下载暂存目录无效。", "DIRECT_INVALID");
    if (jobs.has(jobId)) throw problem("下载任务已在进行。", "DIRECT_INVALID");
    const steam = requireClient();
    const controller = new AbortController();
    const job = { controller, cancelled: false };
    jobs.set(jobId, job);
    const signal = controller.signal;
    let last = 0;
    const progress = (stage, extra = {}, force = false) => {
      const time = now();
      if (!force && time - last < PROGRESS_INTERVAL_MS) return;
      last = time;
      emit({ event: "progress", jobId, itemId, stage, ...extra });
    };
    const aborted = () => {
      if (signal.aborted) throw problem("下载已取消。", "DIRECT_CANCELLED");
    };
    try {
      progress("prepare", {}, true);
      const { requestCode } = await steamCall("清单", () =>
        steam.getManifestRequestCode(appId, depotId, manifestId, "public"),
      );
      aborted();
      const { key } = await steamCall("解密密钥", () =>
        steam.getDepotDecryptionKey(appId, depotId),
      );
      aborted();
      const { servers } = await steamCall("内容服务器", () =>
        steam.getContentServers(appId),
      );
      aborted();
      const hosts = (Array.isArray(servers) ? servers : [])
        .filter(
          (server) =>
            typeof server?.Host === "string" &&
            /^[a-z0-9.:-]{1,253}$/i.test(server.Host),
        )
        .map((server) => ({
          base:
            (server.https_support === "mandatory" ? "https://" : "http://") +
            server.Host,
          host: server.Host.replace(/:\d+$/, ""),
          failures: 0,
          used: 0,
        }));
      if (!hosts.length)
        throw problem("Steam 没有返回可用的内容服务器。", "DIRECT_NETWORK");
      let rotation = 0;
      const pickHosts = () => {
        const ordered = [...hosts].sort((a, b) => a.failures - b.failures);
        const start = rotation++ % ordered.length;
        return ordered
          .slice(start)
          .concat(ordered.slice(0, start))
          .sort((a, b) => a.failures - b.failures);
      };
      const fromHosts = async (label, fetchOne, attempts = CHUNK_ATTEMPTS) => {
        let lastError;
        const candidates = pickHosts();
        for (let attempt = 0; attempt < attempts; attempt++) {
          aborted();
          const host = candidates[attempt % candidates.length];
          try {
            const value = await fetchOne(host);
            host.used++;
            return value;
          } catch (error) {
            if (signal.aborted)
              throw problem("下载已取消。", "DIRECT_CANCELLED");
            host.failures++;
            lastError = error;
          }
        }
        if (
          lastError instanceof depot.DepotError &&
          lastError.code !== "DEPOT_CHUNK_CORRUPT"
        )
          throw lastError;
        const reason = lastError?.message;
        if (!reason)
          throw problem(`${label}下载失败，请检查网络后重试。`, "DIRECT_NETWORK");
        // The diagnostic keeps the wrapped reason translatable: HTTP errors carry
        // their own, and chunk corruption messages are fixed catalog sentences.
        throw problem(`${label}下载失败：${reason}`, "DIRECT_NETWORK", {
          diagnostic: {
            kind: "message",
            key: `${label}下载失败：{0}`,
            values: [
              lastError.diagnostic ||
                (lastError instanceof depot.DepotError
                  ? { kind: "message", key: reason, values: [] }
                  : reason),
            ],
          },
        });
      };

      progress("manifest", {}, true);
      const manifest = await fromHosts("清单", async (host) => {
        const bytes = await httpRequest(
          `${host.base}/depot/${depotId}/manifest/${manifestId}/5/${requestCode}`,
          { agents, signal, timeoutMs: 60000, maxBytes: 256 * 1024 * 1024 },
        );
        return depot.decodeManifest(bytes, key);
      });
      const plan = depot.planManifest(manifest);
      if (requireDescriptor !== false && !plan.hasDescriptor)
        throw problem(
          "这个工坊物品没有 descriptor.mod，不是可以加载的钢四模组。",
          "DIRECT_NOT_A_MOD",
        );
      aborted();
      // The old version stays in place until the swap, so the whole new size must fit.
      const needed = depot.requiredSpace(plan.totalBytes);
      const available = await freeSpace(path.dirname(stagingDir));
      if (available !== null && available < needed)
        throw problem(
          `磁盘空间不足：需要约 ${formatBytes(needed)}，当前可用 ${formatBytes(available)}。`,
          "DIRECT_NO_SPACE",
          { needed, available },
        );

      await fs.mkdir(stagingDir);
      for (const directory of plan.directories)
        await fs.mkdir(path.join(stagingDir, ...directory.split("/")));
      for (const file of plan.files) {
        const handle = await fs.open(
          path.join(stagingDir, ...file.path.split("/")),
          "wx",
        );
        try {
          if (file.size) await handle.truncate(file.size);
        } finally {
          await handle.close();
        }
      }

      const total = plan.totalBytes;
      let done = 0;
      const started = now();
      progress("download", { done, total, files: plan.files.length }, true);
      const queue = [...plan.chunks];
      let firstError = null;
      const lane = async () => {
        try {
          await drain();
        } catch (error) {
          // The first real failure wins; the others are the abort it caused.
          if (!firstError) firstError = error;
          controller.abort();
        }
      };
      const drain = async () => {
        while (queue.length) {
          aborted();
          const chunk = queue.shift();
          const data = await fromHosts("分块", async (host) => {
            const raw = await httpRequest(
              `${host.base}/depot/${depotId}/chunk/${chunk.sha}`,
              {
                agents,
                signal,
                timeoutMs: 60000,
                maxBytes: depot.LIMITS.chunkBytes + 1024 * 1024,
              },
            );
            return depot.decodeChunk(raw, key, {
              sha: chunk.sha,
              size: chunk.size,
            });
          });
          for (const target of chunk.targets) {
            aborted();
            const handle = await fs.open(
              path.join(stagingDir, ...target.path.split("/")),
              "r+",
            );
            try {
              await handle.write(data, 0, data.length, target.offset);
            } finally {
              await handle.close();
            }
            done += data.length;
          }
          progress("download", {
            done,
            total,
            files: plan.files.length,
            elapsedMs: now() - started,
          });
        }
      };
      const lanes = Math.min(config.concurrency, Math.max(1, queue.length));
      await Promise.all(Array.from({ length: lanes }, lane));
      if (firstError) throw firstError;

      progress("verify", { done: 0, total: plan.files.length }, true);
      let verified = 0;
      for (const file of plan.files) {
        aborted();
        if (file.size > 0) {
          const digest = await sha1File(
            path.join(stagingDir, ...file.path.split("/")),
          );
          if (digest !== file.sha1)
            throw problem("文件校验失败：" + file.path, "DIRECT_VERIFY_FAILED");
        }
        verified++;
        progress("verify", { done: verified, total: plan.files.length });
      }
      progress("verify", { done: verified, total: plan.files.length }, true);
      return {
        itemId,
        manifestId,
        files: plan.files.length,
        bytes: plan.totalBytes,
        chunks: plan.chunks.length,
        elapsedMs: now() - started,
        hosts: hosts
          .filter((host) => host.used)
          .map((host) => ({ host: host.host, requests: host.used })),
      };
    } catch (error) {
      if (job.cancelled) throw problem("下载已取消。", "DIRECT_CANCELLED");
      if (error instanceof DirectError || error instanceof depot.DepotError)
        throw error;
      if (error?.code === "EEXIST")
        throw problem("下载暂存目录已存在，未覆盖。", "DIRECT_FAILED");
      if (["ENOSPC", "EDQUOT"].includes(error?.code))
        throw problem("磁盘空间不足，下载已停止。", "DIRECT_NO_SPACE");
      if (["EACCES", "EPERM", "EROFS"].includes(error?.code))
        throw problem("没有写入下载库的权限。", "DIRECT_FAILED");
      throw problem(
        error?.message ? "下载失败：" + error.message : "下载失败。",
        "DIRECT_FAILED",
      );
    } finally {
      jobs.delete(jobId);
    }
  }

  // Whether this account may read HOI4's Workshop depot at all: the depot key is
  // refused (AccessDenied) for accounts that do not own the game.
  async function verifyAccess() {
    const steam = requireClient();
    try {
      await steam.getDepotDecryptionKey(appId, depotId);
      return { owned: true };
    } catch (error) {
      if (eresultName(session(), error?.eresult) === "AccessDenied")
        return { owned: false };
      throw problem(
        "无法确认账号是否拥有《钢铁雄心 IV》，请稍后重试。",
        "DIRECT_NETWORK",
      );
    }
  }

  function cancel({ jobId } = {}) {
    const job = jobs.get(jobId);
    if (job) {
      job.cancelled = true;
      job.controller.abort();
    }
    return { cancelled: !!job };
  }

  function dispose() {
    for (const job of jobs.values()) {
      job.cancelled = true;
      job.controller.abort();
    }
    cancelLogin();
    disconnect();
    agents.destroy();
  }

  return {
    configure,
    details,
    collection,
    probe,
    connect,
    disconnect,
    status,
    startQr,
    startCredentials,
    submitCode,
    cancelLogin,
    verifyAccess,
    download,
    cancel,
    dispose,
  };
}

async function diskFreeSpace(directory) {
  try {
    const stats = await fs.statfs(directory);
    const bytes = Number(stats.bavail) * Number(stats.bsize);
    return Number.isFinite(bytes) ? bytes : null;
  } catch {
    return null;
  }
}

function formatBytes(bytes) {
  if (bytes >= 1024 ** 3) return (bytes / 1024 ** 3).toFixed(1) + " GB";
  return Math.max(1, Math.round(bytes / 1024 ** 2)) + " MB";
}

function sha1File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha1");
    const stream = createReadStream(file);
    stream.on("data", (part) => hash.update(part));
    stream.once("error", reject);
    stream.once("end", () => resolve(hash.digest("hex")));
  });
}

// steam-session's default CM transport for SteamClient logins throws from a
// reconnect race on slow connections (measured 2026-12-07); the HTTPS Web API
// transport carries the same IAuthenticationService calls without it.
function defaultAuthTransport({ proxyUrl }) {
  // Resolve the helpers from steam-session's own dependency tree, so the transport
  // and the HTTP client always come from the same copy it was built against.
  const base = path.dirname(require.resolve("steam-session/package.json"));
  const { HttpClient, getProxyAgent } = require(
    require.resolve("@doctormckay/stdlib/http", { paths: [base] }),
  );
  const WebApiTransport =
    require("steam-session/dist/transports/WebApiTransport").default;
  const agent = proxyUrl ? getProxyAgent(true, proxyUrl) : undefined;
  return new WebApiTransport(
    new HttpClient(agent ? { httpsAgent: agent } : {}),
  );
}

module.exports = { createDirectEngine, DirectError };
