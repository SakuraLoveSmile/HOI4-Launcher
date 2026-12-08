"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { EventEmitter } = require("node:events");
const steamSession = require("steam-session");
const {
  createDirectEngine,
} = require("../electron/workshop-direct-engine.cjs");
const { HttpError } = require("../electron/workshop-http.cjs");
const { plainDiagnostic } = require("../electron/diagnostic-message.cjs");
const { buildDepot } = require("./fixtures/workshop-cdn.cjs");

const { EResult } = steamSession;
const steamError = (name) =>
  Object.assign(new Error(name), { eresult: EResult[name] });
const TOKEN = "r".repeat(40);

function fakeSteamUser(behavior = {}) {
  const instances = [];
  class FakeSteam extends EventEmitter {
    constructor(options) {
      super();
      this.options = options;
      instances.push(this);
    }
    logOn(details) {
      this.logOnDetails = details;
      setImmediate(() => {
        if (behavior.logOnError) {
          this.emit("error", behavior.logOnError);
          return;
        }
        this.steamID = { getSteamID64: () => "76561190000000001" };
        this.emit("loggedOn", { ip_country_code: behavior.country ?? "CN" });
      });
    }
    logOff() {
      this.loggedOff = true;
    }
    async getManifestRequestCode(...args) {
      this.manifestRequest = args;
      if (behavior.requestCodeError) throw behavior.requestCodeError;
      return { requestCode: "777" };
    }
    async getDepotDecryptionKey(...args) {
      this.keyRequest = args;
      if (behavior.keyError) throw behavior.keyError;
      return { key: behavior.key };
    }
    async getContentServers() {
      return {
        servers: behavior.servers ?? [
          { Host: "a.cdn.test", https_support: "mandatory" },
          { Host: "b.cdn.test:8080", https_support: "optional" },
        ],
      };
    }
  }
  return { FakeSteam, instances };
}

function fakeCdn(
  built,
  { failHosts = [], corrupt = new Map(), gate = null } = {},
) {
  const log = [];
  const request = async (url, options = {}) => {
    const target = new URL(url);
    log.push(`${target.protocol}//${target.host}${target.pathname}`);
    if (failHosts.includes(target.hostname))
      throw new HttpError("服务器 {0} 返回 HTTP {1}。", {
        values: [target.hostname, 503],
        status: 503,
        code: "HTTP_STATUS",
        host: target.hostname,
      });
    if (/^\/depot\/394360\/manifest\/456\/5\/777$/.test(target.pathname))
      return built.manifest;
    const match = /^\/depot\/394360\/chunk\/([a-f0-9]{40})$/.exec(
      target.pathname,
    );
    if (!match) throw new Error("unexpected request " + url);
    if (gate)
      await new Promise((resolve, reject) => {
        gate.then(resolve);
        options.signal?.addEventListener(
          "abort",
          () => reject(new HttpError("已取消。", { code: "ABORTED" })),
          { once: true },
        );
      });
    if (corrupt.get(match[1]) === target.hostname)
      return crypto.randomBytes(80);
    const chunk = built.chunks.get(match[1]);
    if (!chunk)
      throw new HttpError("404", {
        status: 404,
        code: "HTTP_STATUS",
        host: target.hostname,
      });
    return chunk;
  };
  return { request, log };
}

const modFiles = () => [
  {
    path: "descriptor.mod",
    data: Buffer.from(
      'version="1.0"\nname="Test Mod"\nsupported_version="1.15.*"\n',
    ),
  },
  { path: "common", directory: true },
  {
    path: "common/national_focus/test.txt",
    data: Buffer.from("focus_tree = { id = test }\n".repeat(3000)),
  },
  { path: "gfx/flags/TST.tga", data: crypto.randomBytes(150 * 1024) },
  { path: "gfx/flags/copy.tga", data: Buffer.alloc(0) },
];

async function setup(
  t,
  {
    files = modFiles(),
    steam = {},
    cdn = {},
    engine: engineOptions = {},
    depotOptions = {},
  } = {},
) {
  const directory = await fs.mkdtemp(
    path.join(os.tmpdir(), "ironclad-direct-engine-"),
  );
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const built = buildDepot(files, {
    chunkSize: 32 * 1024,
    format: "zstd",
    ...depotOptions,
  });
  const { FakeSteam, instances } = fakeSteamUser({ key: built.key, ...steam });
  const server = fakeCdn(built, cdn);
  const events = [];
  const engine = createDirectEngine({
    steamUser: () => FakeSteam,
    steamSession: () => steamSession,
    createAuthTransport: () => null,
    emit: (event) => events.push(event),
    httpRequest: server.request,
    freeSpace: async () => null,
    ...engineOptions,
  });
  t.after(() => engine.dispose());
  engine.configure({ concurrency: 4, logonId: 4242 });
  return {
    directory,
    built,
    engine,
    events,
    instances,
    server,
    stagingDir: path.join(directory, "staging"),
  };
}

const job = (stagingDir, extra = {}) => ({
  jobId: crypto.randomUUID(),
  itemId: "123",
  manifestId: "456",
  stagingDir,
  ...extra,
});

// Compare file bytes without asking assert for a diff of large buffers.
async function assertSameFile(file, expected) {
  const actual = await fs.readFile(file);
  assert.ok(
    actual.equals(expected),
    `${file} differs from the manifest content`,
  );
}

test("a signed-in download writes every file exactly and reports its stages", async (t) => {
  const files = modFiles();
  const context = await setup(t, { files });
  const account = await context.engine.connect({ refreshToken: TOKEN });
  assert.deepEqual(account, { steamId: "76561190000000001", country: "CN" });
  const steam = context.instances[0];
  assert.equal(steam.options.webCompatibilityMode, true);
  assert.equal(steam.options.renewRefreshTokens, true);
  assert.equal(steam.logOnDetails.machineName, "IRONCLAD");
  assert.equal(steam.logOnDetails.logonID, 4242);

  const result = await context.engine.download(job(context.stagingDir));
  assert.deepEqual(steam.manifestRequest, [394360, 394360, "456", "public"]);
  assert.equal(result.files, 4);
  assert.equal(
    result.bytes,
    files.reduce((sum, file) => sum + (file.data?.length || 0), 0),
  );
  for (const file of files.filter((entry) => entry.data))
    await assertSameFile(
      path.join(context.stagingDir, ...file.path.split("/")),
      file.data,
    );
  assert.ok(
    (await fs.stat(path.join(context.stagingDir, "common"))).isDirectory(),
  );
  const stages = [
    ...new Set(
      context.events
        .filter((event) => event.event === "progress")
        .map((event) => event.stage),
    ),
  ];
  assert.deepEqual(stages, ["prepare", "manifest", "download", "verify"]);
  const last = context.events
    .filter((event) => event.stage === "verify")
    .at(-1);
  assert.deepEqual([last.done, last.total], [4, 4]);
  // HTTPS where the server demands it, plain HTTP with the port otherwise.
  assert.ok(
    context.server.log.some((entry) =>
      entry.startsWith("https://a.cdn.test/depot/"),
    ),
  );
  assert.ok(
    context.server.log.some((entry) =>
      entry.startsWith("http://b.cdn.test:8080/depot/"),
    ),
  );
});

test("a failing CDN host is skipped and a damaged chunk is fetched again elsewhere", async (t) => {
  const files = modFiles();
  const damaged = crypto
    .createHash("sha1")
    .update(files[2].data.subarray(0, 32 * 1024))
    .digest("hex");
  const context = await setup(t, {
    files,
    cdn: {
      failHosts: ["a.cdn.test"],
      corrupt: new Map([[damaged, "b.cdn.test"]]),
    },
  });
  // b serves a damaged copy of one chunk; a is down; c has everything.
  context.instances.length = 0;
  await context.engine.connect({ refreshToken: TOKEN });
  context.instances[0].getContentServers = async () => ({
    servers: [
      { Host: "a.cdn.test", https_support: "mandatory" },
      { Host: "b.cdn.test", https_support: "mandatory" },
      { Host: "c.cdn.test", https_support: "mandatory" },
    ],
  });
  const result = await context.engine.download(job(context.stagingDir));
  assert.equal(result.files, 4);
  assert.ok(!result.hosts.some((host) => host.host === "a.cdn.test"));
  await assertSameFile(
    path.join(context.stagingDir, "common/national_focus/test.txt"),
    files[2].data,
  );
});

test("a chunk no host can serve fails the download as a network error, not a cancel", async (t) => {
  const context = await setup(t, {
    cdn: { failHosts: ["a.cdn.test", "b.cdn.test"] },
  });
  await context.engine.connect({ refreshToken: TOKEN });
  await assert.rejects(
    context.engine.download(job(context.stagingDir)),
    (error) => {
      assert.equal(error.code, "DIRECT_NETWORK");
      assert.match(error.message, /^清单下载失败：服务器 [ab]\.cdn\.test 返回 HTTP 503。$/);
      // Both levels stay catalog messages, so the UI can translate the whole line.
      const node = plainDiagnostic(error.diagnostic);
      assert.equal(node?.key, "清单下载失败：{0}");
      assert.equal(node.values[0].key, "服务器 {0} 返回 HTTP {1}。");
      assert.match(node.values[0].values[0], /^[ab]\.cdn\.test$/);
      assert.equal(node.values[0].values[1], 503);
      return true;
    },
  );
});

test("unsafe manifests and non-mods stop before anything is written", async (t) => {
  const unsafe = await setup(t, {
    files: [
      { path: "descriptor.mod", data: Buffer.from("name=x") },
      { path: "../evil.txt", data: Buffer.from("x") },
    ],
  });
  await unsafe.engine.connect({ refreshToken: TOKEN });
  await assert.rejects(unsafe.engine.download(job(unsafe.stagingDir)), {
    code: "DEPOT_UNSAFE_PATH",
  });
  await assert.rejects(fs.stat(unsafe.stagingDir), { code: "ENOENT" });

  const notMod = await setup(t, {
    files: [{ path: "readme.txt", data: Buffer.from("hello") }],
  });
  await notMod.engine.connect({ refreshToken: TOKEN });
  await assert.rejects(notMod.engine.download(job(notMod.stagingDir)), {
    code: "DIRECT_NOT_A_MOD",
  });
  const result = await notMod.engine.download(
    job(notMod.stagingDir, { requireDescriptor: false }),
  );
  assert.equal(result.files, 1);
});

test("too little free space is refused with the amount needed", async (t) => {
  const context = await setup(t, { engine: { freeSpace: async () => 1024 } });
  await context.engine.connect({ refreshToken: TOKEN });
  await assert.rejects(
    context.engine.download(job(context.stagingDir)),
    (error) => {
      assert.equal(error.code, "DIRECT_NO_SPACE");
      assert.ok(error.needed > 64 * 1024 * 1024);
      assert.equal(error.available, 1024);
      return true;
    },
  );
  await assert.rejects(fs.stat(context.stagingDir), { code: "ENOENT" });
});

test("cancelling a running download stops every lane", async (t) => {
  let open;
  const gate = new Promise((resolve) => (open = resolve));
  const context = await setup(t, { cdn: { gate } });
  await context.engine.connect({ refreshToken: TOKEN });
  const request = job(context.stagingDir);
  const running = context.engine.download(request);
  while (!context.events.some((event) => event.stage === "download"))
    await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(context.engine.status().jobs, [request.jobId]);
  assert.deepEqual(context.engine.cancel({ jobId: request.jobId }), {
    cancelled: true,
  });
  await assert.rejects(running, { code: "DIRECT_CANCELLED" });
  open();
  assert.deepEqual(context.engine.status().jobs, []);
});

test("Steam refusals become clear errors", async (t) => {
  const denied = await setup(t, {
    steam: { keyError: steamError("AccessDenied") },
  });
  await assert.rejects(denied.engine.download(job(denied.stagingDir)), {
    code: "DIRECT_NOT_CONNECTED",
  });
  await denied.engine.connect({ refreshToken: TOKEN });
  await assert.rejects(
    denied.engine.download(job(denied.stagingDir)),
    (error) => {
      assert.equal(error.code, "DIRECT_ACCESS_DENIED");
      assert.match(error.message, /钢铁雄心 IV/);
      return true;
    },
  );
  assert.deepEqual(await denied.engine.verifyAccess(), { owned: false });

  const expired = await setup(t, {
    steam: { logOnError: steamError("InvalidPassword") },
  });
  await assert.rejects(expired.engine.connect({ refreshToken: TOKEN }), {
    code: "DIRECT_TOKEN_INVALID",
  });
  assert.equal(expired.instances[0].loggedOff, true);
  await assert.rejects(expired.engine.connect({ refreshToken: "short" }), {
    code: "DIRECT_TOKEN_INVALID",
  });

  const limited = await setup(t, {
    steam: { logOnError: steamError("RateLimitExceeded") },
  });
  await assert.rejects(limited.engine.connect({ refreshToken: TOKEN }), {
    code: "DIRECT_RATE_LIMITED",
  });
});

test("session drops and renewed tokens are reported to the main process", async (t) => {
  const context = await setup(t);
  await context.engine.connect({ refreshToken: TOKEN });
  assert.deepEqual(await context.engine.verifyAccess(), { owned: true });
  const steam = context.instances[0];
  steam.emit("refreshToken", "n".repeat(50));
  steam.emit("refreshToken", "short");
  steam.emit("disconnected", 0, "gone");
  assert.deepEqual(
    context.events.filter((event) => event.event !== "progress"),
    [
      { event: "token", refreshToken: "n".repeat(50) },
      { event: "session", state: "disconnected", reason: "network" },
    ],
  );
  assert.equal(context.engine.status().connected, false);
});

test("item details are normalized and anything that is not a public HOI4 item is refused", async (t) => {
  const responses = [];
  const engine = createDirectEngine({
    steamUser: () => fakeSteamUser().FakeSteam,
    steamSession: () => steamSession,
    httpRequest: async (url, options) => {
      responses.push([url, options.form]);
      if (url.endsWith("/GetCollectionDetails/v1/"))
        return Buffer.from(
          JSON.stringify({
            response: {
              collectiondetails: [
                {
                  result: 1,
                  children: [
                    { publishedfileid: "30", sortorder: 2, filetype: 0 },
                    { publishedfileid: "20", sortorder: 1, filetype: 0 },
                    { publishedfileid: "99", sortorder: 0, filetype: 2 },
                  ],
                },
              ],
            },
          }),
        );
      const base = {
        result: 1,
        consumer_app_id: 394360,
        visibility: 0,
        banned: false,
        hcontent_file: "555",
        file_size: "10",
        time_updated: 1700000000,
      };
      return Buffer.from(
        JSON.stringify({
          response: {
            publishedfiledetails: [
              {
                ...base,
                publishedfileid: "1",
                title: "Good",
                tags: [{ tag: "Gameplay" }],
                preview_url: "https://x/y.png",
              },
              { ...base, publishedfileid: "2", consumer_app_id: 281990 },
              { ...base, publishedfileid: "3", banned: true },
              { ...base, publishedfileid: "4", visibility: 1 },
              { ...base, publishedfileid: "5", hcontent_file: "0" },
              { ...base, publishedfileid: "6", file_type: 2 },
              { publishedfileid: "7", result: 9 },
              { publishedfileid: "../8", result: 1 },
            ],
          },
        }),
      );
    },
  });
  t.after(() => engine.dispose());
  const items = await engine.details(["1", "2", "3", "4", "5", "6", "7"]);
  assert.deepEqual(
    items.map((item) => [item.id, item.available, item.reason]),
    [
      ["1", true, null],
      ["2", false, "other-game"],
      ["3", false, "banned"],
      ["4", false, "not-public"],
      ["5", false, "no-content"],
      ["6", false, "collection"],
      ["7", false, "not-found"],
    ],
  );
  assert.deepEqual(items[0], {
    id: "1",
    available: true,
    reason: null,
    title: "Good",
    manifestId: "555",
    size: 10,
    updatedAt: 1700000000,
    preview: "https://x/y.png",
    tags: ["Gameplay"],
  });
  assert.equal(responses[0][1].itemcount, "7");
  assert.equal(responses[0][1]["publishedfileids[6]"], "7");
  assert.deepEqual(await engine.collection("10"), ["20", "30"]);
  await assert.rejects(engine.details(["1", "x"]), { code: "DIRECT_INVALID" });
});

function fakeLogin(behavior = {}) {
  const sessions = [];
  class FakeLoginSession extends EventEmitter {
    constructor(platform, options) {
      super();
      this.platform = platform;
      this.options = options;
      sessions.push(this);
    }
    async startWithQR() {
      return { qrChallengeUrl: "https://s.team/q/1/111" };
    }
    async startWithCredentials(details) {
      this.credentials = details;
      if (behavior.credentialsError) throw behavior.credentialsError;
      return behavior.credentialsResult ?? { actionRequired: false };
    }
    async submitSteamGuardCode(code) {
      this.code = code;
      if (code !== "ABCDE") throw steamError("TwoFactorCodeMismatch");
    }
    cancelLoginAttempt() {
      this.cancelled = true;
    }
  }
  return {
    module: { ...steamSession, LoginSession: FakeLoginSession },
    sessions,
  };
}

test("QR sign-in reports rotation, scanning, success and a blocked phone approval", async (t) => {
  const login = fakeLogin();
  const events = [];
  const engine = createDirectEngine({
    steamUser: () => fakeSteamUser().FakeSteam,
    steamSession: () => login.module,
    createAuthTransport: () => null,
    emit: (event) => events.push(event),
  });
  t.after(() => engine.dispose());
  const started = await engine.startQr();
  assert.equal(started.challengeUrl, "https://s.team/q/1/111");
  const session = login.sessions[0];
  assert.equal(
    session.platform,
    steamSession.EAuthTokenPlatformType.SteamClient,
  );
  assert.equal(session.options.machineFriendlyName, "IRONCLAD");
  session.emit("debug", "poll response", {
    newChallengeUrl: "https://s.team/q/1/222",
  });
  session.emit("remoteInteraction");
  session.refreshToken = "t".repeat(60);
  session.accountName = "player";
  session.emit("authenticated");
  assert.deepEqual(
    events.map((event) => [
      event.state,
      event.challengeUrl ?? event.accountName ?? null,
    ]),
    [
      ["qr", "https://s.team/q/1/222"],
      ["scanned", null],
      ["authenticated", "player"],
    ],
  );
  assert.equal(events[2].refreshToken, "t".repeat(60));
  assert.equal(engine.status().login, null);

  const again = await engine.startQr();
  login.sessions[1].emit("error", steamError("FileNotFound"));
  assert.deepEqual(events.at(-1), {
    event: "login",
    loginId: again.loginId,
    kind: "qr",
    state: "failed",
    reason: "denied",
  });
});

test("password sign-in asks for the code Steam wants and keeps a mistyped code retryable", async (t) => {
  const { EAuthSessionGuardType } = steamSession;
  const login = fakeLogin({
    credentialsResult: {
      actionRequired: true,
      validActions: [
        { type: EAuthSessionGuardType.DeviceConfirmation },
        { type: EAuthSessionGuardType.DeviceCode },
      ],
    },
  });
  const engine = createDirectEngine({
    steamUser: () => fakeSteamUser().FakeSteam,
    steamSession: () => login.module,
    createAuthTransport: () => null,
  });
  t.after(() => engine.dispose());
  await assert.rejects(
    engine.startCredentials({ accountName: "", password: "x" }),
    { code: "DIRECT_INVALID" },
  );
  await assert.rejects(
    engine.startCredentials({ accountName: "a", password: "x", code: "12" }),
    { code: "DIRECT_INVALID" },
  );
  const started = await engine.startCredentials({
    accountName: " player ",
    password: "secret",
  });
  assert.equal(started.next, "code");
  assert.equal(login.sessions[0].credentials.accountName, "player");
  assert.equal(
    login.sessions[0].credentials.persistence,
    steamSession.ESessionPersistence.Persistent,
  );
  await assert.rejects(
    engine.submitCode({ loginId: started.loginId, code: "zzzzz" }),
    { code: "DIRECT_CODE_MISMATCH" },
  );
  assert.deepEqual(
    await engine.submitCode({ loginId: started.loginId, code: "abcde" }),
    { loginId: started.loginId, next: "wait" },
  );
  await assert.rejects(engine.submitCode({ loginId: "other", code: "ABCDE" }), {
    code: "DIRECT_LOGIN_GONE",
  });

  const wrong = fakeLogin({ credentialsError: steamError("InvalidPassword") });
  const second = createDirectEngine({
    steamUser: () => fakeSteamUser().FakeSteam,
    steamSession: () => wrong.module,
    createAuthTransport: () => null,
  });
  t.after(() => second.dispose());
  await assert.rejects(
    second.startCredentials({ accountName: "a", password: "b" }),
    { code: "DIRECT_LOGIN_INVALID" },
  );
  assert.equal(second.status().login, null);
});
