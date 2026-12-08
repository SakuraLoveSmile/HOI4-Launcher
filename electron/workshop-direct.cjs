"use strict";

// Main-process side of "launcher download" (docs/mod-repository.md 3–5). Owns the
// signed-in account (the refresh token is kept only through safeStorage), the
// download library on disk, a sequential job queue and update checks. All Steam
// and CDN traffic happens in the utility process behind `createClient`; this side
// decides what may be written where, and swaps verified downloads in atomically.
//
// Library layout (5.1):
//   <root>/index.json                    what each item is (manifest, title, sizes)
//   <root>/394360/<id>/                  the item, exactly as the manifest lists it
//   <root>/.staging/<id>-<job>/          a download in progress
//   <root>/.staging/<id>-<job>.intent.json / .previous / .removed   swap bookkeeping
const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID, randomInt } = require("node:crypto");
const depot = require("./workshop-depot.cjs");
const { parseProxy } = require("./workshop-http.cjs");
const { attachDiagnostic, plainDiagnostic } = require("./diagnostic-message.cjs");

const CONTENT_DIR = String(depot.APP_ID);
const STAGING_DIR = ".staging";
const INDEX_FILE = "index.json";
const ITEM_ID = /^\d{1,20}$/;
const JOB_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const KEEP_FINISHED_JOBS = 30;
const IDLE_MS = 10 * 60 * 1000;
const PROBE_TTL_MS = 10 * 60 * 1000;
const DETAILS_BATCH = 500;
const COLLECTIONS_PER_LOOKUP = 5;
const ACTIVE_LOGIN = new Set([
  "qr",
  "scanned",
  "code",
  "email",
  "confirm",
  "waiting",
  "saving",
]);
const PROGRESS_STAGES = new Set(["prepare", "manifest", "download", "verify"]);
const PROXY_MODES = new Set(["system", "direct", "manual"]);

function fail(message, code = "DIRECT_FAILED") {
  const error = new Error(message);
  error.code = code;
  return error;
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const safeInt = (value) =>
  Number.isSafeInteger(value) && value >= 0 ? value : null;
const isoTime = (value) =>
  typeof value === "string" &&
  value.length <= 40 &&
  !Number.isNaN(Date.parse(value))
    ? value
    : null;

// Windows briefly locks freshly written files (indexers, antivirus); a directory
// rename right after a download can fail with EPERM/EBUSY and succeed a moment later.
async function renameWithRetry(from, to, attempts = 6) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fs.rename(from, to);
    } catch (error) {
      if (
        attempt >= attempts ||
        !["EPERM", "EBUSY", "EACCES"].includes(error?.code)
      )
        throw error;
      await delay(150 * attempt);
    }
  }
}

// "directory", "link" (symlink or junction), "other", or null when missing.
async function entryKind(target) {
  try {
    const stat = await fs.lstat(target);
    if (stat.isSymbolicLink()) return "link";
    return stat.isDirectory() ? "directory" : "other";
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}

// { state: "ok" | "missing" | "corrupt", value }
async function readJson(file, limit = 8 * 1024 * 1024) {
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.size > limit)
      return { state: "corrupt", value: null };
    return { state: "ok", value: JSON.parse(await fs.readFile(file, "utf8")) };
  } catch (error) {
    if (error?.code === "ENOENT") return { state: "missing", value: null };
    if (error instanceof SyntaxError) return { state: "corrupt", value: null };
    throw error;
  }
}

async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${randomUUID().slice(0, 8)}.tmp`;
  try {
    const handle = await fs.open(temporary, "wx");
    try {
      await handle.writeFile(JSON.stringify(value, null, 2) + "\n", "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    await renameWithRetry(temporary, file);
  } finally {
    await fs.rm(temporary, { force: true }).catch(() => {});
  }
}

async function freeBytes(directory) {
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

function normalizeConfig(raw) {
  const proxyMode = PROXY_MODES.has(raw?.proxy?.mode)
    ? raw.proxy.mode
    : "system";
  let proxyUrl =
    typeof raw?.proxy?.url === "string"
      ? raw.proxy.url.trim().slice(0, 512)
      : "";
  try {
    const parsed = parseProxy(proxyUrl);
    if (parsed && (parsed.username || parsed.password)) proxyUrl = "";
  } catch {
    proxyUrl = "";
  }
  return {
    version: 1,
    libraryRoot:
      typeof raw?.libraryRoot === "string" &&
      raw.libraryRoot.length <= 1024 &&
      path.isAbsolute(raw.libraryRoot)
        ? path.resolve(raw.libraryRoot)
        : null,
    proxy: {
      mode: proxyMode === "manual" && !proxyUrl ? "system" : proxyMode,
      url: proxyUrl,
    },
    concurrency:
      Number.isSafeInteger(raw?.concurrency) &&
      raw.concurrency >= 2 &&
      raw.concurrency <= 16
        ? raw.concurrency
        : 8,
    logonId:
      Number.isSafeInteger(raw?.logonId) &&
      raw.logonId > 0 &&
      raw.logonId <= 0xffffffff
        ? raw.logonId
        : 0,
  };
}

function normalizeEntry(raw) {
  if (!raw || typeof raw !== "object") return null;
  return {
    title: typeof raw.title === "string" ? raw.title.slice(0, 256) : "",
    manifestId:
      typeof raw.manifestId === "string" && ITEM_ID.test(raw.manifestId)
        ? raw.manifestId
        : null,
    updatedAt: safeInt(raw.updatedAt),
    bytes: safeInt(raw.bytes),
    files: safeInt(raw.files),
    downloadedAt: isoTime(raw.downloadedAt),
    verifiedAt: isoTime(raw.verifiedAt),
  };
}

function accountNameOf(value) {
  return typeof value === "string" ? value.trim().slice(0, 64) : "";
}

// Turns Chromium's proxy rule ("PROXY host:port; DIRECT") into what the worker
// can use. Only plain HTTP proxies can carry CONNECT tunnels here.
function proxyFromRule(rule) {
  const first = String(rule || "")
    .split(";")[0]
    .trim();
  const match = /^(PROXY|HTTPS|SOCKS4|SOCKS5|SOCKS)\s+(\S+)$/i.exec(first);
  if (!match) return { url: "", note: null };
  if (match[1].toUpperCase() !== "PROXY")
    return {
      url: "",
      note: match[1].toUpperCase().startsWith("SOCKS")
        ? "socks-unsupported"
        : "https-unsupported",
    };
  try {
    const parsed = new URL("http://" + match[2]);
    if (!parsed.hostname || parsed.pathname !== "/" || parsed.username)
      return { url: "", note: "invalid" };
    return { url: `http://${parsed.host}`, note: null };
  } catch {
    return { url: "", note: "invalid" };
  }
}

// QR modules as one SVG path ("M x y h n v 1 h -n z" per dark run), so the page can
// draw it without any HTML from here.
function qrImage(challengeUrl) {
  if (
    typeof challengeUrl !== "string" ||
    !/^https:\/\/\S{1,500}$/.test(challengeUrl)
  )
    return null;
  const { encode } = require("uqr");
  const { size, data } = encode(challengeUrl, { ecc: "M", border: 2 });
  let d = "";
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; ) {
      if (!data[y][x]) {
        x++;
        continue;
      }
      let run = 1;
      while (x + run < size && data[y][x + run]) run++;
      d += `M${x} ${y}h${run}v1h-${run}z`;
      x += run;
    }
  }
  return { size, path: d };
}

function readDescriptorName(text) {
  const match = /^\s*name\s*=\s*"((?:\\.|[^"\\])*)"/m.exec(text);
  return match ? match[1].replace(/\\(["\\])/g, "$1").slice(0, 256) : "";
}

function createWorkshopDirectService({
  storageDirectory,
  defaultLibraryRoot,
  createClient,
  safeStorage,
  resolveSystemProxy = async () => "DIRECT",
  isGameRunning = async () => false,
  // Throws while other launcher work reads mod folders (snapshots, coverage …).
  assertReplaceAllowed = async () => {},
  // Folders the library must not overlap, such as the mod repository.
  reservedRoots = async () => [],
  onChange = () => {},
  now = Date.now,
  idleMs = IDLE_MS,
}) {
  const configPath = path.join(storageDirectory, "config.json");
  const accountPath = path.join(storageDirectory, "account.json");
  const iso = () => new Date(now()).toISOString();

  let config = null;
  let accountFile = null; // { accountName, token (base64 | null), expired, persistent }
  let tokenCache = null;
  let access = "unknown";
  let connected = false;
  let country = null;
  let login = null;
  const earlyLoginEvents = new Map();
  let network = null;
  let proxyState = { url: "", note: null };
  let library = null;
  let updates = new Map();
  let checkedAt = null;
  const jobs = [];
  let running = null;
  let client = null;
  let idleTimer = null;
  let revision = 0;
  let disposed = false;
  let ready = null;
  let lock = Promise.resolve();

  // In-process observers (jobs awaited by the repository, 6.4).
  const listeners = new Set();
  const changed = () => {
    revision++;
    try {
      onChange();
    } catch {}
    for (const listener of [...listeners])
      try {
        listener();
      } catch {}
  };
  const exclusive = (task) => {
    const run = lock.then(task, task);
    lock = run.catch(() => {});
    return run;
  };
  const currentRoot = () => config?.libraryRoot || defaultLibraryRoot;
  const loginActive = (current = login) =>
    !!current && ACTIVE_LOGIN.has(current.state);
  const isBusy = () => !!running || jobs.some((job) => job.state === "queued");

  function encryptionAvailable() {
    try {
      if (!safeStorage?.isEncryptionAvailable?.()) return false;
      // Linux without a keyring falls back to a fixed key; that is not protection.
      if (safeStorage.getSelectedStorageBackend?.() === "basic_text")
        return false;
      return true;
    } catch {
      return false;
    }
  }

  function worker() {
    if (disposed) throw fail("启动器下载服务已关闭。", "DIRECT_DISPOSED");
    client ??= createClient({ onEvent: handleEvent, onExit: handleExit });
    return client;
  }

  // ---- startup ---------------------------------------------------------------------------
  function init() {
    ready ??= load().catch((error) => {
      ready = null;
      throw error;
    });
    return ready;
  }

  async function load() {
    await fs.mkdir(storageDirectory, { recursive: true });
    config = normalizeConfig((await readJson(configPath)).value);
    if (!config.logonId) {
      // Distinct from the Steam client's own logon ID, so neither session replaces the other.
      config.logonId = randomInt(1, 0xffffffff);
      await writeJson(configPath, config);
    }
    const stored = (await readJson(accountPath, 64 * 1024)).value;
    if (stored?.version === 1 && accountNameOf(stored.accountName))
      accountFile = {
        accountName: accountNameOf(stored.accountName),
        token:
          typeof stored.token === "string" && stored.token.length <= 16384
            ? stored.token
            : null,
        expired: stored.expired === true || typeof stored.token !== "string",
        persistent: true,
      };
    library = await loadLibrary(currentRoot());
  }

  async function loadLibrary(root) {
    const lib = { root, items: new Map(), error: null };
    const kind = await entryKind(root);
    if (kind === null) return lib;
    if (kind !== "directory") {
      lib.error = "下载库位置不是普通文件夹，请在设置里换一个位置。";
      return lib;
    }
    const indexPath = path.join(root, INDEX_FILE);
    const read = await readJson(indexPath);
    let dirty = false;
    if (
      read.state === "ok" &&
      read.value?.version === 1 &&
      read.value.items &&
      typeof read.value.items === "object"
    )
      for (const [id, raw] of Object.entries(read.value.items)) {
        const entry = ITEM_ID.test(id) ? normalizeEntry(raw) : null;
        if (entry) lib.items.set(id, entry);
      }
    else if (read.state !== "missing") {
      // Keep the damaged file for inspection; the directories are the truth.
      await fs
        .rename(indexPath, `${indexPath}.damaged-${now()}`)
        .catch(() => {});
      dirty = true;
    }
    if (await recoverStaging(lib)) dirty = true;
    if (await reconcile(lib)) dirty = true;
    if (dirty) await saveIndex(lib);
    return lib;
  }

  // Finishes or rolls back swaps interrupted by a crash, then clears leftovers.
  async function recoverStaging(lib) {
    const staging = path.join(lib.root, STAGING_DIR);
    let names;
    try {
      names = await fs.readdir(staging);
    } catch (error) {
      if (error?.code === "ENOENT" || error?.code === "ENOTDIR") return false;
      throw error;
    }
    let dirty = false;
    for (const name of names) {
      const match = /^(\d{1,20})-([a-f0-9-]{36})\.intent\.json$/.exec(name);
      if (!match) continue;
      const [, itemId] = match;
      const base = path.join(staging, `${itemId}-${match[2]}`);
      const final = path.join(lib.root, CONTENT_DIR, itemId);
      const intent = (await readJson(path.join(staging, name), 64 * 1024))
        .value;
      const entry =
        intent?.itemId === itemId ? normalizeEntry(intent.entry) : null;
      const [stagingKind, finalKind, previousKind] = await Promise.all([
        entryKind(base),
        entryKind(final),
        entryKind(base + ".previous"),
      ]);
      if (stagingKind === null && finalKind === "directory" && entry) {
        // The new version was already moved into place; only the index was missing.
        lib.items.set(itemId, entry);
        dirty = true;
      } else if (finalKind === null && previousKind === "directory") {
        // Crashed between moving the old version aside and moving the new one in.
        await renameWithRetry(base + ".previous", final).catch(() => {});
      }
    }
    for (const name of await fs.readdir(staging))
      await fs
        .rm(path.join(staging, name), { recursive: true, force: true })
        .catch(() => {});
    return dirty;
  }

  // The directories are the truth: index entries without a folder go, folders
  // without an entry are listed with an unknown version.
  async function reconcile(lib) {
    let dirty = false;
    let entries = [];
    try {
      entries = await fs.readdir(path.join(lib.root, CONTENT_DIR), {
        withFileTypes: true,
      });
    } catch (error) {
      if (error?.code !== "ENOENT" && error?.code !== "ENOTDIR") throw error;
    }
    const present = new Set(
      entries
        .filter((entry) => entry.isDirectory() && ITEM_ID.test(entry.name))
        .map((entry) => entry.name),
    );
    for (const id of [...lib.items.keys()])
      if (!present.has(id)) {
        lib.items.delete(id);
        dirty = true;
      }
    for (const id of present)
      if (!lib.items.has(id)) {
        let title = "";
        try {
          const descriptor = path.join(
            lib.root,
            CONTENT_DIR,
            id,
            "descriptor.mod",
          );
          const stat = await fs.lstat(descriptor);
          if (stat.isFile() && stat.size <= 256 * 1024)
            title = readDescriptorName(await fs.readFile(descriptor, "utf8"));
        } catch {}
        lib.items.set(id, normalizeEntry({ title }));
        dirty = true;
      }
    return dirty;
  }

  async function saveIndex(lib) {
    const items = Object.fromEntries(
      [...lib.items.entries()].sort(([a], [b]) =>
        BigInt(a) < BigInt(b) ? -1 : 1,
      ),
    );
    await writeJson(path.join(lib.root, INDEX_FILE), {
      version: 1,
      app: depot.APP_ID,
      items,
    });
  }

  async function ensureLibraryDirectories(lib) {
    for (const directory of [
      lib.root,
      path.join(lib.root, CONTENT_DIR),
      path.join(lib.root, STAGING_DIR),
    ]) {
      await fs.mkdir(directory, { recursive: true });
      if ((await entryKind(directory)) !== "directory")
        throw fail(
          "下载库位置包含链接或文件，请在设置里换一个位置。",
          "DIRECT_LIBRARY",
        );
    }
  }

  // ---- worker plumbing -------------------------------------------------------------------
  async function effectiveProxy() {
    if (config.proxy.mode === "direct") return { url: "", note: null };
    if (config.proxy.mode === "manual")
      return { url: config.proxy.url, note: null };
    let rule = "";
    try {
      rule = await resolveSystemProxy("https://api.steampowered.com/");
    } catch {}
    return proxyFromRule(rule);
  }

  async function configureWorker() {
    proxyState = await effectiveProxy();
    await worker().call("configure", {
      proxyUrl: proxyState.url,
      concurrency: config.concurrency,
      logonId: config.logonId,
    });
    touch();
  }

  // The worker (and the Steam session in it) goes away after a quiet period.
  function touch() {
    clearTimeout(idleTimer);
    if (disposed) return;
    idleTimer = setTimeout(sleepWorker, idleMs);
    idleTimer.unref?.();
  }

  function sleepWorker() {
    if (isBusy() || loginActive()) {
      touch();
      return;
    }
    if (client?.running()) client.dispose();
    if (connected) {
      connected = false;
      changed();
    }
  }

  function handleEvent(message) {
    if (!message || typeof message !== "object") return;
    if (message.event === "progress") onProgress(message);
    else if (message.event === "login") onLogin(message);
    else if (message.event === "session") {
      connected = false;
      changed();
    } else if (message.event === "token") onRenewedToken(message.refreshToken);
  }

  function handleExit() {
    connected = false;
    if (loginActive()) {
      login.state = "failed";
      login.reason = "worker";
    }
    changed();
  }

  // ---- account ---------------------------------------------------------------------------
  function readToken() {
    if (tokenCache) return tokenCache;
    if (!accountFile?.token || accountFile.expired) return null;
    try {
      tokenCache = safeStorage.decryptString(
        Buffer.from(accountFile.token, "base64"),
      );
      return tokenCache;
    } catch {
      // Another Windows user, a reset keychain or a copied profile: sign in again.
      accountFile.expired = true;
      return null;
    }
  }

  async function storeAccount(accountName, token) {
    tokenCache = token;
    const persistent = encryptionAvailable();
    accountFile = { accountName, token: null, expired: false, persistent };
    if (persistent) {
      accountFile.token = safeStorage.encryptString(token).toString("base64");
      await writeJson(accountPath, {
        version: 1,
        accountName,
        token: accountFile.token,
        savedAt: iso(),
      });
    } else await fs.rm(accountPath, { force: true });
  }

  async function expireAccount() {
    tokenCache = null;
    connected = false;
    access = "unknown";
    if (!accountFile) return;
    accountFile.expired = true;
    accountFile.token = null;
    if (accountFile.persistent)
      await writeJson(accountPath, {
        version: 1,
        accountName: accountFile.accountName,
        token: null,
        expired: true,
        savedAt: iso(),
      }).catch(() => {});
    changed();
  }

  function onRenewedToken(token) {
    if (
      !accountFile ||
      accountFile.expired ||
      typeof token !== "string" ||
      token.length < 20 ||
      token.length > 4096
    )
      return;
    storeAccount(accountFile.accountName, token).catch(() => {});
  }

  async function connectAccount() {
    const token = readToken();
    if (!token)
      throw fail(
        accountFile?.expired
          ? "登录已失效，请重新登录 Steam 账号。"
          : "请先登录 Steam 账号。",
        "DIRECT_NOT_SIGNED_IN",
      );
    await configureWorker();
    try {
      const info = await worker().call("connect", { refreshToken: token });
      connected = true;
      country =
        typeof info?.country === "string" && /^[A-Z]{2}$/.test(info.country)
          ? info.country
          : country;
      changed();
      return info;
    } catch (error) {
      if (error?.code === "DIRECT_TOKEN_INVALID") await expireAccount();
      throw error;
    }
  }

  async function verifyAccount() {
    try {
      await connectAccount();
      const result = await worker().call("verifyAccess");
      access = result?.owned ? "ok" : "denied";
    } catch {
      // Network trouble is reported by the next real download, not here.
    } finally {
      changed();
      touch();
    }
  }

  // ---- sign-in ---------------------------------------------------------------------------
  function onLogin(message) {
    if (typeof message.loginId !== "string") return;
    if (!login || login.id !== message.loginId) {
      // A result can overtake the reply that names the login; keep the newest few.
      earlyLoginEvents.set(message.loginId, message);
      if (earlyLoginEvents.size > 4)
        earlyLoginEvents.delete(earlyLoginEvents.keys().next().value);
      return;
    }
    applyLogin(login, message);
  }

  function applyLogin(current, message) {
    if (!loginActive(current) && current.state !== "starting") return;
    if (message.state === "qr" && current.kind === "qr") {
      const qr = qrImage(message.challengeUrl);
      if (qr) {
        current.qr = qr;
        current.state = "qr";
      }
    } else if (message.state === "scanned") current.state = "scanned";
    else if (message.state === "expired") current.state = "expired";
    else if (message.state === "failed") {
      current.state = "failed";
      current.reason = [
        "denied",
        "invalid-password",
        "rate-limited",
        "code-mismatch",
        "network",
      ].includes(message.reason)
        ? message.reason
        : "network";
    } else if (message.state === "authenticated") {
      current.state = "saving";
      finishLogin(current, message).catch(() => {
        if (login === current) {
          current.state = "failed";
          current.reason = "storage";
        }
        changed();
      });
    }
    changed();
  }

  async function finishLogin(current, message) {
    const token = message.refreshToken;
    if (typeof token !== "string" || token.length < 20 || token.length > 4096)
      throw fail("登录凭据无效。");
    const accountName =
      accountNameOf(message.accountName) || current.accountName || "Steam";
    // A new sign-in replaces whatever session was open before.
    if (client?.running()) await client.call("disconnect").catch(() => {});
    connected = false;
    access = "unknown";
    await storeAccount(accountName, token);
    if (login === current) current.state = "done";
    changed();
    verifyAccount();
  }

  async function startLogin(input = {}) {
    await init();
    if (isBusy())
      throw fail("请等待下载完成或取消下载后再登录。", "DIRECT_BUSY");
    await cancelLogin();
    const method = input?.method;
    if (method !== "qr" && method !== "password")
      throw fail("不支持的登录方式。", "DIRECT_INVALID");
    await configureWorker();
    let current;
    if (method === "qr") {
      const result = await worker().call("startQr");
      const qr = qrImage(result?.challengeUrl);
      if (!qr)
        throw fail(
          "Steam 没有返回可用的二维码，请重试。",
          "DIRECT_BAD_RESPONSE",
        );
      current = {
        id: result.loginId,
        kind: "qr",
        state: "qr",
        qr,
        reason: null,
        accountName: "",
      };
    } else {
      const accountName = accountNameOf(input.accountName);
      const result = await worker().call("startCredentials", {
        accountName,
        password: typeof input.password === "string" ? input.password : "",
        code: typeof input.code === "string" ? input.code : "",
      });
      const next = result?.next;
      if (next === "unsupported") {
        await worker()
          .call("cancelLogin")
          .catch(() => {});
        throw fail(
          "这个账号需要的验证方式启动器还不支持，请改用扫码登录。",
          "DIRECT_LOGIN_UNSUPPORTED",
        );
      }
      current = {
        id: result.loginId,
        kind: "password",
        state: ["code", "email", "confirm"].includes(next) ? next : "waiting",
        qr: null,
        reason: null,
        accountName,
      };
    }
    login = current;
    const early = earlyLoginEvents.get(current.id);
    earlyLoginEvents.clear();
    if (early) applyLogin(current, early);
    changed();
    return publicLogin();
  }

  async function submitLoginCode(code) {
    await init();
    const current = login;
    if (!current || !["code", "email", "confirm"].includes(current.state))
      throw fail("当前登录不需要验证码，请重新开始登录。", "DIRECT_LOGIN_GONE");
    await worker().call("submitCode", {
      loginId: current.id,
      code: typeof code === "string" ? code : "",
    });
    if (
      login === current &&
      ["code", "email", "confirm"].includes(current.state)
    )
      current.state = "waiting";
    changed();
    return publicLogin();
  }

  async function cancelLogin() {
    const current = login;
    login = null;
    earlyLoginEvents.clear();
    if (current && loginActive(current) && client?.running())
      await client.call("cancelLogin").catch(() => {});
    if (current) changed();
    return { cancelled: !!current };
  }

  async function logout() {
    await init();
    if (isBusy())
      throw fail("请等待下载完成或取消下载后再退出登录。", "DIRECT_BUSY");
    await cancelLogin();
    if (client?.running()) await client.call("disconnect").catch(() => {});
    connected = false;
    tokenCache = null;
    accountFile = null;
    access = "unknown";
    country = null;
    await fs.rm(accountPath, { force: true });
    changed();
    return getState();
  }

  async function probeNetwork({ force = false } = {}) {
    await init();
    if (!force && network && now() - network.checkedAt < PROBE_TTL_MS)
      return { ...network };
    await configureWorker();
    try {
      const result = await worker().call("probe");
      network = {
        country: result?.country ?? null,
        checkedAt: now(),
        error: null,
      };
    } catch (error) {
      network = {
        country: null,
        checkedAt: now(),
        error: error?.message || "无法连接 Steam。",
      };
    }
    changed();
    return { ...network };
  }

  // ---- lookups ---------------------------------------------------------------------------
  async function fetchDetails(ids) {
    const results = [];
    for (let start = 0; start < ids.length; start += DETAILS_BATCH)
      results.push(
        ...((await worker().call(
          "details",
          ids.slice(start, start + DETAILS_BATCH),
        )) || []),
      );
    return results;
  }

  const activeJobFor = (itemId) =>
    jobs.find(
      (job) =>
        job.itemId === itemId &&
        (job.state === "queued" || job.state === "running"),
    );

  function annotate(item) {
    const entry = library.items.get(item.id);
    return {
      id: item.id,
      title: typeof item.title === "string" ? item.title : "",
      available: item.available === true,
      reason: item.reason ?? null,
      size: safeInt(item.size),
      updatedAt: safeInt(item.updatedAt),
      preview: typeof item.preview === "string" ? item.preview : "",
      tags: Array.isArray(item.tags) ? item.tags : [],
      inLibrary: !!entry,
      upToDate:
        !!entry && !!item.manifestId && entry.manifestId === item.manifestId,
      downloading: !!activeJobFor(item.id),
    };
  }

  async function lookup(text) {
    await init();
    const ids = depot.parseItemReferences(
      typeof text === "string" ? text.slice(0, 64 * 1024) : "",
    );
    if (!ids.length)
      throw fail("没有识别到创意工坊链接或物品 ID。", "DIRECT_INVALID");
    await configureWorker();
    const found = new Map(
      (await fetchDetails(ids)).map((item) => [item.id, item]),
    );
    const items = [];
    let expanded = 0;
    for (const id of ids) {
      const item = found.get(id) ?? {
        id,
        available: false,
        reason: "not-found",
      };
      // The public details API does not always say "collection"; an item without
      // content that has children is one.
      if (
        !item.available &&
        ["collection", "no-content"].includes(item.reason) &&
        expanded < COLLECTIONS_PER_LOOKUP
      ) {
        const children = await worker()
          .call("collection", id)
          .catch(() => null);
        if (Array.isArray(children) && children.length) {
          expanded++;
          const childDetails = new Map(
            (await fetchDetails(children)).map((child) => [child.id, child]),
          );
          items.push({
            ...annotate(item),
            reason: "collection",
            children: children.map((child) =>
              annotate(
                childDetails.get(child) ?? {
                  id: child,
                  available: false,
                  reason: "not-found",
                },
              ),
            ),
          });
          continue;
        }
      }
      items.push(annotate(item));
    }
    return { items };
  }

  // ---- download jobs ---------------------------------------------------------------------
  function validIds(ids) {
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.length > depot.LIMITS.batchItems ||
      ids.some((id) => typeof id !== "string" || !ITEM_ID.test(id))
    )
      throw fail("工坊物品 ID 无效。", "DIRECT_INVALID");
    return [...new Set(ids)];
  }

  function trimJobs() {
    const finished = jobs.filter(
      (job) => !["queued", "running"].includes(job.state),
    );
    for (const job of finished.slice(
      0,
      Math.max(0, finished.length - KEEP_FINISHED_JOBS),
    ))
      jobs.splice(jobs.indexOf(job), 1);
  }

  async function download(ids, { force = false } = {}) {
    await init();
    const wanted = validIds(ids);
    if (!readToken())
      throw fail(
        accountFile?.expired
          ? "登录已失效，请重新登录 Steam 账号。"
          : "请先登录 Steam 账号。",
        "DIRECT_NOT_SIGNED_IN",
      );
    const skipped = [];
    const fresh = [];
    for (const id of wanted)
      activeJobFor(id)
        ? skipped.push({ id, reason: "queued" })
        : fresh.push(id);
    const queued = [];
    if (fresh.length) {
      await configureWorker();
      const found = new Map(
        (await fetchDetails(fresh)).map((item) => [item.id, item]),
      );
      for (const id of fresh) {
        const item = found.get(id);
        const entry = library.items.get(id);
        if (!item || !item.available) {
          skipped.push({
            id,
            reason: item?.reason || "not-found",
            title: item?.title || "",
          });
          continue;
        }
        if (!force && entry?.manifestId === item.manifestId) {
          skipped.push({ id, reason: "up-to-date", title: item.title });
          continue;
        }
        const job = {
          id: randomUUID(),
          itemId: id,
          title: item.title || entry?.title || id,
          manifestId: item.manifestId,
          updatedAt: safeInt(item.updatedAt),
          size: safeInt(item.size),
          state: "queued",
          stage: null,
          done: 0,
          total: safeInt(item.size),
          files: null,
          verified: null,
          speed: null,
          samples: [],
          replace: !!entry,
          error: null,
          errorDiagnostic: null,
          code: null,
          queuedAt: iso(),
          startedAt: null,
          finishedAt: null,
          cancelRequested: false,
        };
        jobs.push(job);
        queued.push(job.id);
      }
    }
    trimJobs();
    changed();
    pump();
    return { queued, skipped };
  }

  function pump() {
    if (running || disposed) return;
    const job = jobs.find((candidate) => candidate.state === "queued");
    if (!job) {
      touch();
      return;
    }
    running = job;
    runJob(job).finally(() => {
      running = null;
      trimJobs();
      changed();
      pump();
    });
  }

  async function assertReplace() {
    if (await isGameRunning())
      throw fail(
        "请先退出游戏，再更新或移除下载库里的模组。",
        "DIRECT_GAME_RUNNING",
      );
    await assertReplaceAllowed();
  }

  function onProgress(message) {
    const job = running;
    if (!job || job.id !== message.jobId || job.stage === "install") return;
    if (PROGRESS_STAGES.has(message.stage)) job.stage = message.stage;
    if (message.stage === "download") {
      job.done = safeInt(message.done) ?? job.done;
      job.total = safeInt(message.total) ?? job.total;
      job.files = safeInt(message.files) ?? job.files;
      const time = now();
      job.samples.push([time, job.done]);
      while (job.samples.length > 2 && time - job.samples[0][0] > 5000)
        job.samples.shift();
      const [since, before] = job.samples[0];
      job.speed =
        time - since >= 500
          ? Math.round(((job.done - before) * 1000) / (time - since))
          : job.speed;
    } else if (message.stage === "verify") job.verified = safeInt(message.done);
    changed();
  }

  async function runJob(job) {
    const lib = library;
    let stagingDir = null;
    job.state = "running";
    job.stage = "connect";
    job.startedAt = iso();
    changed();
    try {
      if (lib.error) throw fail(lib.error, "DIRECT_LIBRARY");
      const finalKind = await entryKind(
        path.join(lib.root, CONTENT_DIR, job.itemId),
      );
      job.replace = lib.items.has(job.itemId) || finalKind !== null;
      if (job.replace) await assertReplace();
      await ensureLibraryDirectories(lib);
      const available = await freeBytes(lib.root);
      if (
        job.size &&
        available !== null &&
        available < depot.requiredSpace(job.size)
      )
        throw fail(
          `磁盘空间不足：需要约 ${formatBytes(depot.requiredSpace(job.size))}，当前可用 ${formatBytes(available)}。`,
          "DIRECT_NO_SPACE",
        );
      await connectAccount();
      if (job.cancelRequested) throw fail("下载已取消。", "DIRECT_CANCELLED");
      stagingDir = path.join(lib.root, STAGING_DIR, `${job.itemId}-${job.id}`);
      job.stage = "prepare";
      changed();
      const result = await worker().call("download", {
        jobId: job.id,
        itemId: job.itemId,
        manifestId: job.manifestId,
        stagingDir,
      });
      if (job.cancelRequested) throw fail("下载已取消。", "DIRECT_CANCELLED");
      job.stage = "install";
      changed();
      await exclusive(() => install(lib, job, stagingDir, result));
      stagingDir = null;
      job.state = "done";
      job.files = safeInt(result?.files);
      job.done = job.total = safeInt(result?.bytes) ?? job.total;
    } catch (error) {
      const cancelled =
        job.cancelRequested || error?.code === "DIRECT_CANCELLED";
      job.state = cancelled ? "cancelled" : "failed";
      job.error = cancelled
        ? null
        : String(error?.message || "下载失败。").slice(0, 500);
      job.errorDiagnostic = cancelled ? null : plainDiagnostic(error?.diagnostic);
      job.code = typeof error?.code === "string" ? error.code : null;
      if (error?.code === "DIRECT_ACCESS_DENIED") access = "denied";
      if (stagingDir)
        await fs
          .rm(stagingDir, { recursive: true, force: true })
          .catch(() => {});
    } finally {
      job.finishedAt = iso();
      job.samples = [];
      job.speed = null;
      touch();
    }
  }

  async function install(lib, job, stagingDir, result) {
    if (library !== lib)
      throw fail("下载库位置已变化，这次下载没有放进去。", "DIRECT_LIBRARY");
    const final = path.join(lib.root, CONTENT_DIR, job.itemId);
    const base = path.join(lib.root, STAGING_DIR, `${job.itemId}-${job.id}`);
    const previous = base + ".previous";
    const intent = base + ".intent.json";
    const time = iso();
    const entry = normalizeEntry({
      title: job.title,
      manifestId: job.manifestId,
      updatedAt: job.updatedAt,
      bytes: safeInt(result?.bytes),
      files: safeInt(result?.files),
      downloadedAt: time,
      verifiedAt: time,
    });
    const existing = await entryKind(final);
    if (existing === "link" || existing === "other")
      throw fail(
        "下载库里这个模组的位置是链接或文件，没有替换。",
        "DIRECT_LIBRARY",
      );
    if (existing) await assertReplace();
    await writeJson(intent, { version: 1, itemId: job.itemId, entry });
    try {
      if (existing) await renameWithRetry(final, previous);
      try {
        await renameWithRetry(stagingDir, final);
      } catch (error) {
        if (existing) await renameWithRetry(previous, final).catch(() => {});
        throw error;
      }
    } catch (error) {
      await fs.rm(intent, { force: true }).catch(() => {});
      if (["EPERM", "EBUSY", "EACCES"].includes(error?.code))
        throw fail(
          "无法替换下载库里的旧版本：文件可能正被游戏或其他程序使用。请关闭后重试。",
          "DIRECT_IN_USE",
        );
      throw error;
    }
    lib.items.set(job.itemId, entry);
    updates.delete(job.itemId);
    // If this write fails, the intent file lets the next start finish the job.
    await saveIndex(lib);
    await fs.rm(intent, { force: true }).catch(() => {});
    if (existing)
      await fs.rm(previous, { recursive: true, force: true }).catch(() => {});
  }

  async function cancelJob(jobId) {
    await init();
    const job =
      typeof jobId === "string" && JOB_ID.test(jobId)
        ? jobs.find((candidate) => candidate.id === jobId)
        : null;
    if (!job) throw fail("找不到这个下载任务。", "DIRECT_INVALID");
    if (job.state === "queued") {
      job.state = "cancelled";
      job.finishedAt = iso();
    } else if (job.state === "running") {
      if (job.stage === "install")
        throw fail("正在放入下载库，马上就好，无法取消。", "DIRECT_BUSY");
      job.cancelRequested = true;
      if (client?.running())
        await client.call("cancel", { jobId }).catch(() => {});
    }
    changed();
    return publicJob(job);
  }

  async function clearJobs() {
    await init();
    for (let index = jobs.length - 1; index >= 0; index--)
      if (!["queued", "running"].includes(jobs[index].state))
        jobs.splice(index, 1);
    changed();
    return getState();
  }

  // ---- library maintenance ---------------------------------------------------------------
  async function checkUpdates() {
    await init();
    const lib = library;
    const ids = [...lib.items.keys()];
    if (ids.length) {
      await configureWorker();
      const next = new Map();
      let dirty = false;
      for (const item of await fetchDetails(ids)) {
        const entry = lib.items.get(item.id);
        if (!entry) continue;
        if (!item.available)
          next.set(item.id, { unavailable: item.reason || "not-found" });
        else if (item.manifestId !== entry.manifestId)
          next.set(item.id, {
            manifestId: item.manifestId,
            updatedAt: safeInt(item.updatedAt),
            size: safeInt(item.size),
            title: typeof item.title === "string" ? item.title : "",
          });
        if (item.title && !entry.title) {
          entry.title = item.title.slice(0, 256);
          dirty = true;
        }
      }
      if (library !== lib) return getState();
      updates = next;
      if (dirty) await exclusive(() => saveIndex(lib));
    }
    checkedAt = iso();
    changed();
    return getState();
  }

  async function remove(ids) {
    await init();
    const wanted = validIds(ids);
    if (wanted.some((id) => activeJobFor(id)))
      throw fail("有模组正在下载，请先取消它的下载。", "DIRECT_BUSY");
    await assertReplace();
    const removed = [];
    await exclusive(async () => {
      const lib = library;
      for (const id of wanted) {
        const final = path.join(lib.root, CONTENT_DIR, id);
        const kind = await entryKind(final);
        if (kind === "link" || kind === "other")
          throw fail(
            "下载库里这个模组的位置是链接或文件，没有移除。",
            "DIRECT_LIBRARY",
          );
        if (kind === "directory") {
          await fs.mkdir(path.join(lib.root, STAGING_DIR), { recursive: true });
          const trash = path.join(
            lib.root,
            STAGING_DIR,
            `${id}-${randomUUID()}.removed`,
          );
          try {
            await renameWithRetry(final, trash);
          } catch (error) {
            if (["EPERM", "EBUSY", "EACCES"].includes(error?.code))
              throw fail(
                "无法移除：文件可能正被游戏或其他程序使用。请关闭后重试。",
                "DIRECT_IN_USE",
              );
            throw error;
          }
          lib.items.delete(id);
          updates.delete(id);
          removed.push(id);
          await saveIndex(lib);
          await fs.rm(trash, { recursive: true, force: true }).catch(() => {});
        } else if (lib.items.delete(id)) {
          updates.delete(id);
          removed.push(id);
          await saveIndex(lib);
        }
      }
    });
    changed();
    return { removed, state: await getState() };
  }

  // ---- settings --------------------------------------------------------------------------
  async function setSettings(input = {}) {
    await init();
    if (!input || typeof input !== "object")
      throw fail("设置无效。", "DIRECT_INVALID");
    const next = { ...config, proxy: { ...config.proxy } };
    if (input.proxyMode !== undefined) {
      if (!PROXY_MODES.has(input.proxyMode))
        throw fail("网络设置无效。", "DIRECT_INVALID");
      next.proxy.mode = input.proxyMode;
    }
    if (input.proxyUrl !== undefined) {
      const text =
        typeof input.proxyUrl === "string" ? input.proxyUrl.trim() : "";
      if (text) {
        let parsed;
        try {
          parsed = parseProxy(
            /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : "http://" + text,
          );
        } catch (error) {
          throw fail(error?.message || "代理地址无效。", "DIRECT_INVALID");
        }
        if (parsed.username || parsed.password)
          throw fail("暂不支持带用户名和密码的代理。", "DIRECT_INVALID");
        if (parsed.pathname !== "/" || parsed.search || parsed.hash)
          throw fail(
            "代理地址只需要主机和端口，例如 http://127.0.0.1:7890。",
            "DIRECT_INVALID",
          );
        next.proxy.url = `http://${parsed.host}`;
      } else next.proxy.url = "";
    }
    if (next.proxy.mode === "manual" && !next.proxy.url)
      throw fail(
        "请填写代理地址，例如 http://127.0.0.1:7890。",
        "DIRECT_INVALID",
      );
    if (input.concurrency !== undefined) {
      if (
        !Number.isSafeInteger(input.concurrency) ||
        input.concurrency < 2 ||
        input.concurrency > 16
      )
        throw fail("同时下载的分块数应在 2 到 16 之间。", "DIRECT_INVALID");
      next.concurrency = input.concurrency;
    }
    const networkChanged =
      next.proxy.mode !== config.proxy.mode ||
      next.proxy.url !== config.proxy.url;
    await writeJson(configPath, next);
    config = next;
    if (networkChanged) {
      network = null;
      // Reconnect through the new route next time; an active download keeps its own.
      if (!isBusy() && client?.running()) {
        await client.call("disconnect").catch(() => {});
        connected = false;
      }
    }
    changed();
    return getState();
  }

  async function setLibraryRoot(directory) {
    await init();
    if (isBusy())
      throw fail("请等待下载完成后再更换下载库位置。", "DIRECT_BUSY");
    let root = null;
    if (directory !== null) {
      if (
        typeof directory !== "string" ||
        !path.isAbsolute(directory) ||
        directory.length > 1024
      )
        throw fail("下载库位置无效。", "DIRECT_INVALID");
      root = path.resolve(directory);
      if (path.parse(root).root === root)
        throw fail(
          "请不要把下载库直接放在磁盘根目录，选一个文件夹。",
          "DIRECT_INVALID",
        );
      // Inside steamapps, <root>/394360 could be Steam's own Workshop folder.
      if (
        root
          .split(/[\\/]+/)
          .some((segment) => segment.toLowerCase() === "steamapps")
      )
        throw fail(
          "下载库不能放在 Steam 的 steamapps 文件夹里，请另选位置。",
          "DIRECT_INVALID",
        );
      if ((await entryKind(root)) !== "directory")
        throw fail("请选择一个已存在的普通文件夹。", "DIRECT_INVALID");
      const inside = (parent, child) => {
        const relative = path.relative(parent, child);
        return (
          relative !== ".." &&
          !relative.startsWith(".." + path.sep) &&
          !path.isAbsolute(relative)
        );
      };
      for (const other of (await reservedRoots()) || [])
        if (
          typeof other === "string" &&
          path.isAbsolute(other) &&
          (inside(path.resolve(other), root) || inside(root, path.resolve(other)))
        )
          throw fail(
            "下载库不能和模组仓库放在同一个位置，请另选文件夹。",
            "DIRECT_INVALID",
          );
      const probe = path.join(
        root,
        `.ironclad-write-test-${randomUUID().slice(0, 8)}`,
      );
      try {
        await fs.writeFile(probe, "", { flag: "wx" });
      } catch {
        throw fail(
          "这个位置没有写入权限，请另选一个文件夹。",
          "DIRECT_INVALID",
        );
      } finally {
        await fs.rm(probe, { force: true }).catch(() => {});
      }
      if (path.resolve(defaultLibraryRoot).toLowerCase() === root.toLowerCase())
        root = null;
    }
    return exclusive(async () => {
      const lib = await loadLibrary(root ?? defaultLibraryRoot);
      const next = { ...config, libraryRoot: root };
      await writeJson(configPath, next);
      config = next;
      library = lib;
      updates = new Map();
      checkedAt = null;
      changed();
      return getState();
    });
  }

  // ---- for the mod repository (docs/mod-repository.md 6.2, 6.4) --------------------------
  const UNAVAILABLE = {
    "not-found": "找不到这个创意工坊物品，它可能已被删除或设为非公开。",
    "other-game": "这个创意工坊物品不属于钢铁雄心4。",
    banned: "这个创意工坊物品已被 Steam 封禁。",
    "not-public": "这个创意工坊物品不是公开的。",
    collection: "这是创意工坊合集，不是单个模组。",
    "no-content": "这个创意工坊物品没有可下载的内容。",
  };

  // Public details of one item; needs no sign-in.
  async function details(itemId) {
    await init();
    const [id] = validIds([itemId]);
    await configureWorker();
    const item = (await fetchDetails([id])).find(
      (candidate) => candidate?.id === id,
    );
    if (!item?.available)
      throw fail(
        UNAVAILABLE[item?.reason] || UNAVAILABLE["not-found"],
        "DIRECT_UNAVAILABLE",
      );
    return {
      id,
      title: item.title || "",
      manifestId: item.manifestId,
      updatedAt: safeInt(item.updatedAt),
      size: safeInt(item.size),
    };
  }

  // What the library holds for one item right now, or null.
  async function libraryEntry(itemId) {
    await init();
    const [id] = validIds([itemId]);
    const entry = library.items.get(id);
    if (!entry || library.error) return null;
    const contentPath = path.join(library.root, CONTENT_DIR, id);
    if ((await entryKind(contentPath)) !== "directory") return null;
    return { id, contentPath, ...entry };
  }

  // Whether the folder still holds exactly as many files and bytes as the verified
  // download wrote: cheap evidence that nobody edited the library copy.
  async function matchesDownload(itemId) {
    const entry = await libraryEntry(itemId);
    if (!entry || entry.files === null || entry.bytes === null) return false;
    let files = 0;
    let bytes = 0;
    const pending = [entry.contentPath];
    while (pending.length) {
      const directory = pending.pop();
      for (const child of await fs.readdir(directory, { withFileTypes: true })) {
        const target = path.join(directory, child.name);
        if (child.isDirectory()) pending.push(target);
        else if (!child.isFile()) return false;
        else {
          files++;
          bytes += (await fs.lstat(target)).size;
          if (files > entry.files || bytes > entry.bytes) return false;
        }
      }
    }
    return files === entry.files && bytes === entry.bytes;
  }

  async function signedIn() {
    await init();
    return !!readToken();
  }

  function waitForJob(job, { signal, onProgress } = {}) {
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        listeners.delete(listener);
        signal?.removeEventListener("abort", abort);
      };
      function listener() {
        if (disposed) {
          cleanup();
          reject(fail("启动器下载服务已关闭。", "DIRECT_DISPOSED"));
          return;
        }
        if (!["queued", "running"].includes(job.state)) {
          cleanup();
          resolve(job);
          return;
        }
        try {
          onProgress?.({ stage: job.stage, done: job.done, total: job.total });
        } catch {}
      }
      function abort() {
        cleanup();
        cancelJob(job.id).catch(() => {});
        reject(signal.reason ?? fail("下载已取消。", "DIRECT_CANCELLED"));
      }
      if (signal?.aborted) return abort();
      listeners.add(listener);
      signal?.addEventListener("abort", abort, { once: true });
      listener();
    });
  }

  // Makes the library hold the newest published version of one item and returns
  // it. Downloads only when the library copy is missing or older (that needs the
  // signed-in account), and waits for that download; `signal` cancels it.
  async function ensureLatest(itemId, { signal, onProgress } = {}) {
    let latest = await details(itemId);
    for (let attempt = 0; ; attempt++) {
      signal?.throwIfAborted();
      const current = await libraryEntry(latest.id);
      if (current && current.manifestId === latest.manifestId)
        return {
          ...current,
          title: latest.title || current.title,
          updatedAt: latest.updatedAt ?? current.updatedAt,
        };
      if (attempt >= 2)
        throw fail(
          "创意工坊上的版本一直在变化，请稍后重试。",
          "DIRECT_CHANGED",
        );
      let job = activeJobFor(latest.id);
      if (!job) {
        const { queued, skipped } = await download([latest.id], {
          force: true,
        });
        job = jobs.find((candidate) => candidate.id === queued[0]);
        if (!job)
          throw fail(
            UNAVAILABLE[skipped[0]?.reason] || "无法开始下载。",
            "DIRECT_UNAVAILABLE",
          );
      }
      await waitForJob(job, { signal, onProgress });
      if (job.state !== "done")
        throw attachDiagnostic(
          fail(
            job.error || "下载已取消。",
            job.code ||
              (job.state === "cancelled" ? "DIRECT_CANCELLED" : "DIRECT_FAILED"),
          ),
          job.errorDiagnostic,
        );
      latest = await details(latest.id);
    }
  }

  // ---- views -----------------------------------------------------------------------------
  function publicLogin() {
    if (!login) return null;
    return {
      id: login.id,
      kind: login.kind,
      state: login.state,
      qr: login.state === "qr" ? login.qr : null,
      reason: login.reason || null,
    };
  }

  function publicJob(job) {
    return {
      id: job.id,
      itemId: job.itemId,
      title: job.title,
      state: job.state,
      stage: job.stage,
      done: job.done,
      total: job.total,
      files: job.files,
      verified: job.verified,
      speed: job.speed,
      replace: job.replace,
      error: job.error,
      errorDiagnostic: job.errorDiagnostic ?? null,
      code: job.code,
      queuedAt: job.queuedAt,
      startedAt: job.startedAt,
      finishedAt: job.finishedAt,
    };
  }

  async function getState() {
    await init();
    const items = [...library.items.entries()]
      .map(([id, entry]) => ({
        id,
        ...entry,
        update: updates.get(id) ?? null,
        downloading: !!activeJobFor(id),
      }))
      .sort(
        (a, b) =>
          (a.title || a.id).localeCompare(b.title || b.id) ||
          a.id.localeCompare(b.id),
      );
    return {
      revision,
      encryption: encryptionAvailable(),
      account: accountFile
        ? {
            accountName: accountFile.accountName,
            persistent: accountFile.persistent,
            expired: accountFile.expired,
            access,
            connected,
            country,
          }
        : null,
      login: publicLogin(),
      network: network ? { ...network } : null,
      settings: {
        libraryRoot: currentRoot(),
        defaultLibraryRoot,
        customLibrary: !!config.libraryRoot,
        proxyMode: config.proxy.mode,
        proxyUrl: config.proxy.url,
        effectiveProxy: proxyState.url.replace(/^http:\/\//, ""),
        proxyNote: proxyState.note,
        concurrency: config.concurrency,
      },
      library: {
        root: library.root,
        contentRoot: path.join(library.root, CONTENT_DIR),
        error: library.error,
        items,
        bytes: items.reduce((sum, item) => sum + (item.bytes || 0), 0),
        checkedAt,
      },
      jobs: jobs.map(publicJob),
      busy: isBusy(),
    };
  }

  // For the launcher scan (5.3) and the repository (6.2): where library content is
  // and what each folder holds.
  async function getLibrary() {
    await init();
    return {
      contentRoot: path.join(library.root, CONTENT_DIR),
      error: library.error,
      items: new Map(
        [...library.items.entries()].map(([id, entry]) => [id, { ...entry }]),
      ),
    };
  }

  function dispose() {
    disposed = true;
    clearTimeout(idleTimer);
    client?.dispose();
    for (const listener of [...listeners])
      try {
        listener();
      } catch {}
  }

  return {
    init,
    getState,
    getLibrary,
    probeNetwork,
    startLogin,
    submitLoginCode,
    cancelLogin: async () => {
      await init();
      await cancelLogin();
      return getState();
    },
    logout,
    lookup,
    download,
    cancelJob,
    clearJobs,
    checkUpdates,
    remove,
    setSettings,
    setLibraryRoot,
    details,
    libraryEntry,
    matchesDownload,
    signedIn,
    ensureLatest,
    isBusy,
    dispose,
  };
}

module.exports = {
  createWorkshopDirectService,
  proxyFromRule,
  qrImage,
  normalizeConfig,
};
