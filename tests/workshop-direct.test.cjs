"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const {
  createWorkshopDirectService,
  proxyFromRule,
} = require("../electron/workshop-direct.cjs");

const TOKEN = "eyJ" + "a".repeat(120);
const PASSWORD = "correct horse battery";

function fakeSafeStorage(available = true) {
  return {
    isEncryptionAvailable: () => available,
    encryptString: (text) =>
      Buffer.from("enc:" + Buffer.from(text).toString("hex")),
    decryptString: (buffer) => {
      const text = buffer.toString();
      if (!text.startsWith("enc:")) throw new Error("cannot decrypt");
      return Buffer.from(text.slice(4), "hex").toString();
    },
  };
}

// Stands in for the utility process: scripted Steam answers, real files in staging.
function fakeWorker(catalog) {
  const calls = [];
  const handlers = {};
  let onEvent = () => {};
  let onExit = () => {};
  let running = false;
  let logins = 0;
  const defaults = {
    configure: (input) => ({ ...input }),
    details: (ids) =>
      ids.map(
        (id) =>
          catalog.get(id) ?? { id, available: false, reason: "not-found" },
      ),
    collection: () => null,
    probe: () => ({ country: "SG" }),
    connect: () => ({ steamId: "76561190000000001", country: "SG" }),
    disconnect: () => ({ connected: false }),
    verifyAccess: () => ({ owned: true }),
    startQr: () => ({
      loginId: `qr-${++logins}`,
      challengeUrl: "https://s.team/q/1/" + logins,
    }),
    startCredentials: () => ({ loginId: `pw-${++logins}`, next: "code" }),
    submitCode: ({ loginId }) => ({ loginId, next: "wait" }),
    cancelLogin: () => ({ cancelled: true }),
    cancel: () => ({ cancelled: true }),
    download: async ({ jobId, itemId, manifestId, stagingDir }) => {
      onEvent({
        event: "progress",
        jobId,
        itemId,
        stage: "download",
        done: 21,
        total: 42,
        files: 2,
      });
      await fs.mkdir(stagingDir);
      await fs.writeFile(
        path.join(stagingDir, "descriptor.mod"),
        `name="Item ${itemId}"\nversion="${manifestId}"\n`,
      );
      await fs.mkdir(path.join(stagingDir, "common"));
      await fs.writeFile(
        path.join(stagingDir, "common", "data.txt"),
        manifestId,
      );
      return { itemId, manifestId, files: 2, bytes: 42, chunks: 2 };
    },
  };
  const client = {
    async call(method, ...args) {
      running = true;
      calls.push([method, ...args]);
      const handler = handlers[method] ?? defaults[method];
      if (!handler) throw new Error("unexpected call " + method);
      return handler(...args);
    },
    dispose() {
      running = false;
    },
    running: () => running,
  };
  return {
    calls,
    handlers,
    emit: (event) => onEvent(event),
    exit: () => {
      running = false;
      onExit();
    },
    createClient: (hooks) => {
      onEvent = hooks.onEvent;
      onExit = hooks.onExit;
      return client;
    },
    of: (method) =>
      calls.filter((call) => call[0] === method).map((call) => call[1]),
  };
}

const item = (id, manifestId, extra = {}) => ({
  id,
  available: true,
  reason: null,
  title: `Item ${id}`,
  manifestId,
  size: 10,
  updatedAt: 1700000000,
  preview: "",
  tags: [],
  ...extra,
});

async function until(check, message = "condition") {
  for (let attempt = 0; attempt < 400; attempt++) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("timed out waiting for " + message);
}

async function setup(t, options = {}) {
  const directory = await fs.mkdtemp(
    path.join(os.tmpdir(), "ironclad-direct-"),
  );
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const catalog = options.catalog ?? new Map([["100", item("100", "1001")]]);
  const worker = options.worker ?? fakeWorker(catalog);
  const flags = {
    gameRunning: false,
    busyElsewhere: false,
    proxyRule: "DIRECT",
    ...options.flags,
  };
  const make = () =>
    createWorkshopDirectService({
      storageDirectory: path.join(directory, "data", "workshop-direct"),
      defaultLibraryRoot: path.join(directory, "data", "workshop-library"),
      createClient: worker.createClient,
      safeStorage: options.safeStorage ?? fakeSafeStorage(),
      resolveSystemProxy: async () => flags.proxyRule,
      isGameRunning: async () => flags.gameRunning,
      assertReplaceAllowed: async () => {
        if (flags.busyElsewhere)
          throw new Error("正在保存组合快照，请等待完成。");
      },
      reservedRoots: async () => options.reservedRoots ?? [],
    });
  const service = make();
  t.after(() => service.dispose());
  return {
    directory,
    catalog,
    worker,
    flags,
    service,
    make,
    libraryRoot: path.join(directory, "data", "workshop-library"),
    accountFile: path.join(
      directory,
      "data",
      "workshop-direct",
      "account.json",
    ),
  };
}

async function signIn(context, token = TOKEN) {
  await context.service.startLogin({ method: "qr" });
  const { login } = await context.service.getState();
  context.worker.emit({
    event: "login",
    loginId: login.id,
    state: "authenticated",
    refreshToken: token,
    accountName: "player",
  });
  await until(
    async () => (await context.service.getState()).account?.access === "ok",
    "sign-in",
  );
}

async function settle(service) {
  await until(async () => !(await service.getState()).busy, "jobs to finish");
  return service.getState();
}

async function treeText(directory) {
  const parts = [];
  for (const entry of await fs.readdir(directory, {
    recursive: true,
    withFileTypes: true,
  }))
    if (entry.isFile())
      parts.push(
        await fs.readFile(
          path.join(entry.parentPath ?? entry.path, entry.name),
          "utf8",
        ),
      );
  return parts.join("\n");
}

test("QR sign-in keeps only an encrypted token and survives a restart", async (t) => {
  const context = await setup(t);
  const started = await context.service.startLogin({ method: "qr" });
  assert.equal(started.state, "qr");
  assert.ok(
    started.qr.size >= 21 && /^M\d+ \d+h\d+v1h-\d+z/.test(started.qr.path),
  );
  context.worker.emit({
    event: "login",
    loginId: started.id,
    state: "qr",
    challengeUrl: "https://s.team/q/1/rotated",
  });
  const rotated = (await context.service.getState()).login;
  assert.notEqual(rotated.qr.path, started.qr.path);
  context.worker.emit({
    event: "login",
    loginId: started.id,
    state: "scanned",
  });
  assert.deepEqual((await context.service.getState()).login, {
    id: started.id,
    kind: "qr",
    state: "scanned",
    qr: null,
    reason: null,
  });
  context.worker.emit({
    event: "login",
    loginId: started.id,
    state: "authenticated",
    refreshToken: TOKEN,
    accountName: "player",
  });
  await until(
    async () => (await context.service.getState()).account?.access === "ok",
    "access check",
  );
  const state = await context.service.getState();
  assert.equal(state.login.state, "done");
  assert.deepEqual(state.account, {
    accountName: "player",
    persistent: true,
    expired: false,
    access: "ok",
    connected: true,
    country: "SG",
  });
  assert.deepEqual(context.worker.of("connect"), [{ refreshToken: TOKEN }]);
  // The token is nowhere in plain text: not in the page state, not on disk.
  assert.ok(!JSON.stringify(state).includes(TOKEN));
  assert.ok(!(await treeText(context.directory)).includes(TOKEN));
  assert.ok(
    JSON.parse(await fs.readFile(context.accountFile, "utf8")).token.length >
      TOKEN.length,
  );

  const restarted = context.make();
  t.after(() => restarted.dispose());
  assert.equal((await restarted.getState()).account.accountName, "player");
  await restarted.download(["100"]);
  await settle(restarted);
  assert.deepEqual(context.worker.of("connect").at(-1), {
    refreshToken: TOKEN,
  });
});

test("without OS encryption the sign-in lasts only for this run", async (t) => {
  const context = await setup(t, { safeStorage: fakeSafeStorage(false) });
  await signIn(context);
  assert.equal((await context.service.getState()).account.persistent, false);
  await assert.rejects(fs.stat(context.accountFile), { code: "ENOENT" });
  const restarted = context.make();
  t.after(() => restarted.dispose());
  assert.equal((await restarted.getState()).account, null);
});

test("password sign-in waits for the Steam Guard code and never stores the password", async (t) => {
  const context = await setup(t);
  const started = await context.service.startLogin({
    method: "password",
    accountName: " player ",
    password: PASSWORD,
  });
  assert.equal(started.state, "code");
  assert.deepEqual(context.worker.of("startCredentials"), [
    { accountName: "player", password: PASSWORD, code: "" },
  ]);
  await assert.rejects(
    context.service
      .submitLoginCode("ABCDE")
      .then(() => context.service.submitLoginCode("ABCDE")),
    {
      code: "DIRECT_LOGIN_GONE",
    },
  );
  assert.equal((await context.service.getState()).login.state, "waiting");
  context.worker.emit({
    event: "login",
    loginId: started.id,
    state: "authenticated",
    refreshToken: TOKEN,
    accountName: "",
  });
  await until(
    async () => (await context.service.getState()).account?.access === "ok",
    "sign-in",
  );
  assert.equal(
    (await context.service.getState()).account.accountName,
    "player",
  );
  assert.ok(!(await treeText(context.directory)).includes(PASSWORD));
  assert.ok(
    !JSON.stringify(await context.service.getState()).includes(PASSWORD),
  );
});

test("a refused phone approval and a sign-in Steam cannot finish here are explained", async (t) => {
  const context = await setup(t);
  const started = await context.service.startLogin({ method: "qr" });
  context.worker.emit({
    event: "login",
    loginId: started.id,
    state: "failed",
    reason: "denied",
  });
  assert.deepEqual((await context.service.getState()).login, {
    id: started.id,
    kind: "qr",
    state: "failed",
    qr: null,
    reason: "denied",
  });
  // An event for a login that is no longer current changes nothing.
  context.worker.emit({
    event: "login",
    loginId: "qr-0",
    state: "authenticated",
    refreshToken: TOKEN,
  });
  assert.equal((await context.service.getState()).account, null);

  context.worker.handlers.startCredentials = () => ({
    loginId: "pw-x",
    next: "unsupported",
  });
  await assert.rejects(
    context.service.startLogin({
      method: "password",
      accountName: "a",
      password: "b",
    }),
    {
      code: "DIRECT_LOGIN_UNSUPPORTED",
    },
  );
  await assert.rejects(context.service.startLogin({ method: "sms" }), {
    code: "DIRECT_INVALID",
  });
  context.worker.exit();
  assert.equal((await context.service.getState()).account, null);
});

test("downloads go through staging into the library and its index", async (t) => {
  const context = await setup(t);
  await assert.rejects(context.service.download(["100"]), {
    code: "DIRECT_NOT_SIGNED_IN",
  });
  await signIn(context);
  const queued = await context.service.download(["100", "100", "404"]);
  assert.equal(queued.queued.length, 1);
  assert.deepEqual(queued.skipped, [
    { id: "404", reason: "not-found", title: "" },
  ]);
  const state = await settle(context.service);
  assert.equal(state.jobs[0].state, "done");
  assert.equal(state.jobs[0].done, 42);
  assert.deepEqual(
    state.library.items.map((entry) => [
      entry.id,
      entry.title,
      entry.manifestId,
      entry.files,
      entry.bytes,
    ]),
    [["100", "Item 100", "1001", 2, 42]],
  );
  const folder = path.join(context.libraryRoot, "394360", "100");
  assert.match(
    await fs.readFile(path.join(folder, "descriptor.mod"), "utf8"),
    /version="1001"/,
  );
  assert.deepEqual(
    await fs.readdir(path.join(context.libraryRoot, ".staging")),
    [],
  );
  const index = JSON.parse(
    await fs.readFile(path.join(context.libraryRoot, "index.json"), "utf8"),
  );
  assert.equal(index.items["100"].manifestId, "1001");
  const download = context.worker.of("download")[0];
  assert.equal(
    download.stagingDir,
    path.join(context.libraryRoot, ".staging", `100-${download.jobId}`),
  );
  assert.deepEqual(
    await context.service
      .getLibrary()
      .then((library) => library.items.get("100").manifestId),
    "1001",
  );
});

test("an item already current is skipped; a new manifest replaces the folder in one step", async (t) => {
  const context = await setup(t);
  await signIn(context);
  await context.service.download(["100"]);
  await settle(context.service);
  assert.deepEqual((await context.service.download(["100"])).skipped, [
    { id: "100", reason: "up-to-date", title: "Item 100" },
  ]);
  context.catalog.set("100", item("100", "1002"));
  const checked = await context.service.checkUpdates();
  assert.equal(checked.library.items[0].update.manifestId, "1002");
  await context.service.download(["100"]);
  const state = await settle(context.service);
  assert.equal(state.jobs.at(-1).replace, true);
  assert.equal(state.library.items[0].manifestId, "1002");
  assert.equal(state.library.items[0].update, null);
  const folder = path.join(context.libraryRoot, "394360", "100");
  assert.equal(
    await fs.readFile(path.join(folder, "common", "data.txt"), "utf8"),
    "1002",
  );
  assert.deepEqual(
    await fs.readdir(path.join(context.libraryRoot, ".staging")),
    [],
  );
});

test("while the game runs, new items download but library items are not replaced", async (t) => {
  const context = await setup(t);
  context.catalog.set("200", item("200", "2001"));
  await signIn(context);
  await context.service.download(["100"]);
  await settle(context.service);
  context.flags.gameRunning = true;
  context.catalog.set("100", item("100", "1002"));
  await context.service.download(["100", "200"]);
  const state = await settle(context.service);
  const byItem = Object.fromEntries(
    state.jobs.slice(-2).map((job) => [job.itemId, job]),
  );
  assert.equal(byItem["100"].state, "failed");
  assert.equal(byItem["100"].code, "DIRECT_GAME_RUNNING");
  assert.equal(byItem["200"].state, "done");
  assert.equal(
    await fs.readFile(
      path.join(context.libraryRoot, "394360", "100", "common", "data.txt"),
      "utf8",
    ),
    "1001",
  );
  context.flags.gameRunning = false;
  context.flags.busyElsewhere = true;
  await context.service.download(["100"]);
  assert.match((await settle(context.service)).jobs.at(-1).error, /组合快照/);
});

test("failed and cancelled downloads leave the library untouched", async (t) => {
  const context = await setup(t);
  context.catalog.set("200", item("200", "2001"));
  context.catalog.set("300", item("300", "3001"));
  await signIn(context);
  context.worker.handlers.download = async ({ stagingDir }) => {
    await fs.mkdir(stagingDir);
    await fs.writeFile(path.join(stagingDir, "partial"), "x");
    throw Object.assign(new Error("文件校验失败：x"), {
      code: "DIRECT_VERIFY_FAILED",
    });
  };
  await context.service.download(["100"]);
  let state = await settle(context.service);
  assert.deepEqual(
    [state.jobs[0].state, state.jobs[0].code, state.jobs[0].error],
    ["failed", "DIRECT_VERIFY_FAILED", "文件校验失败：x"],
  );
  assert.deepEqual(state.library.items, []);
  assert.deepEqual(
    await fs.readdir(path.join(context.libraryRoot, ".staging")),
    [],
  );

  let release;
  context.worker.handlers.download = ({ stagingDir }) =>
    new Promise((resolve, reject) => {
      release = async () => {
        await fs.mkdir(stagingDir).catch(() => {});
        reject(
          Object.assign(new Error("下载已取消。"), {
            code: "DIRECT_CANCELLED",
          }),
        );
      };
    });
  context.worker.handlers.cancel = ({ jobId }) => {
    release();
    return { cancelled: !!jobId };
  };
  const { queued } = await context.service.download(["200", "300"]);
  await until(
    async () =>
      (await context.service.getState()).jobs.some(
        (job) => job.itemId === "200" && job.stage === "prepare",
      ),
    "job start",
  );
  await context.service.cancelJob(queued[1]);
  await context.service.cancelJob(queued[0]);
  state = await settle(context.service);
  assert.deepEqual(
    state.jobs.slice(-2).map((job) => [job.itemId, job.state, job.error]),
    [
      ["200", "cancelled", null],
      ["300", "cancelled", null],
    ],
  );
  assert.equal(context.worker.of("download").length, 2);
  assert.deepEqual(state.library.items, []);
  assert.deepEqual(
    await fs.readdir(path.join(context.libraryRoot, ".staging")),
    [],
  );
  assert.equal((await context.service.clearJobs()).jobs.length, 0);
});

test("an expired sign-in is kept as expired and asks for a new sign-in", async (t) => {
  const context = await setup(t);
  await signIn(context);
  context.worker.handlers.connect = () => {
    throw Object.assign(new Error("登录已失效，请重新登录 Steam 账号。"), {
      code: "DIRECT_TOKEN_INVALID",
    });
  };
  context.worker.handlers.download = undefined;
  // A fresh service decrypts the stored token and finds it rejected.
  const restarted = context.make();
  t.after(() => restarted.dispose());
  await restarted.download(["100"]);
  const state = await settle(restarted);
  assert.equal(state.jobs[0].code, "DIRECT_TOKEN_INVALID");
  assert.equal(state.account.expired, true);
  assert.equal(
    JSON.parse(await fs.readFile(context.accountFile, "utf8")).token,
    null,
  );
  await assert.rejects(
    restarted.download(["100"]),
    (error) =>
      error.code === "DIRECT_NOT_SIGNED_IN" && /失效/.test(error.message),
  );
});

test("a renewed token replaces the stored one, and signing out forgets it", async (t) => {
  const context = await setup(t);
  await signIn(context);
  const renewed = "eyJ" + "b".repeat(150);
  context.worker.emit({ event: "token", refreshToken: renewed });
  const stored = async () =>
    fakeSafeStorage().decryptString(
      Buffer.from(
        JSON.parse(await fs.readFile(context.accountFile, "utf8")).token,
        "base64",
      ),
    );
  await until(async () => (await stored()) === renewed, "token save");
  // Short or missing tokens are ignored.
  context.worker.emit({ event: "token", refreshToken: "x" });
  assert.equal(await stored(), renewed);
  const state = await context.service.logout();
  assert.equal(state.account, null);
  await assert.rejects(fs.stat(context.accountFile), { code: "ENOENT" });
  assert.ok(context.worker.of("disconnect").length >= 1);
});

test("an interrupted swap is rolled back or finished on the next start", async (t) => {
  const context = await setup(t);
  const root = context.libraryRoot;
  const staging = path.join(root, ".staging");
  const write = async (directory, text) => {
    await fs.mkdir(directory, { recursive: true });
    await fs.writeFile(path.join(directory, "descriptor.mod"), text);
  };
  const job1 = crypto.randomUUID();
  const job2 = crypto.randomUUID();
  // 100: crashed after moving the old version aside, before moving the new one in.
  await write(path.join(staging, `100-${job1}`), 'name="new"');
  await write(path.join(staging, `100-${job1}.previous`), 'name="old"');
  await fs.writeFile(
    path.join(staging, `100-${job1}.intent.json`),
    JSON.stringify({
      version: 1,
      itemId: "100",
      entry: { title: "new", manifestId: "2" },
    }),
  );
  // 200: crashed after the new version was in place, before the index was written.
  await write(path.join(root, "394360", "200"), 'name="fresh"');
  await fs.writeFile(
    path.join(staging, `200-${job2}.intent.json`),
    JSON.stringify({
      version: 1,
      itemId: "200",
      entry: { title: "fresh", manifestId: "9" },
    }),
  );
  await write(path.join(staging, `300-${crypto.randomUUID()}.removed`), "x");
  await fs.writeFile(
    path.join(root, "index.json"),
    JSON.stringify({
      version: 1,
      items: {
        100: { title: "old", manifestId: "1" },
        200: { title: "stale", manifestId: "8" },
      },
    }),
  );
  const state = await context.service.getState();
  assert.deepEqual(
    state.library.items.map((entry) => [
      entry.id,
      entry.title,
      entry.manifestId,
    ]),
    [
      ["200", "fresh", "9"],
      ["100", "old", "1"],
    ],
  );
  assert.equal(
    await fs.readFile(
      path.join(root, "394360", "100", "descriptor.mod"),
      "utf8",
    ),
    'name="old"',
  );
  assert.deepEqual(await fs.readdir(staging), []);
  const index = JSON.parse(
    await fs.readFile(path.join(root, "index.json"), "utf8"),
  );
  assert.equal(index.items["200"].manifestId, "9");
});

test("folders on disk decide what the library holds", async (t) => {
  const context = await setup(t);
  const root = context.libraryRoot;
  await fs.mkdir(path.join(root, "394360", "555"), { recursive: true });
  await fs.writeFile(
    path.join(root, "394360", "555", "descriptor.mod"),
    'version="1"\nname="Hand \\"Copied\\""\n',
  );
  await fs.mkdir(path.join(root, "394360", "not-an-id"));
  await fs.writeFile(path.join(root, "index.json"), "{ broken");
  const state = await context.service.getState();
  assert.deepEqual(
    state.library.items.map((entry) => [
      entry.id,
      entry.title,
      entry.manifestId,
    ]),
    [["555", 'Hand "Copied"', null]],
  );
  assert.ok(
    (await fs.readdir(root)).some((name) =>
      name.startsWith("index.json.damaged-"),
    ),
  );
  const restarted = context.make();
  t.after(() => restarted.dispose());
  await fs.rm(path.join(root, "394360", "555"), { recursive: true });
  assert.deepEqual((await restarted.getState()).library.items, []);
});

test("update checks flag new versions and items that went away; removal is guarded", async (t) => {
  const context = await setup(t);
  context.catalog.set("200", item("200", "2001"));
  await signIn(context);
  await context.service.download(["100", "200"]);
  await settle(context.service);
  context.catalog.set("100", item("100", "1001", { title: "" }));
  context.catalog.set("200", { id: "200", available: false, reason: "banned" });
  const checked = await context.service.checkUpdates();
  assert.deepEqual(
    checked.library.items.map((entry) => [entry.id, entry.update]),
    [
      ["100", null],
      ["200", { unavailable: "banned" }],
    ],
  );
  assert.ok(checked.library.checkedAt);

  context.flags.gameRunning = true;
  await assert.rejects(context.service.remove(["100"]), {
    code: "DIRECT_GAME_RUNNING",
  });
  context.flags.gameRunning = false;
  await assert.rejects(context.service.remove(["../x"]), {
    code: "DIRECT_INVALID",
  });
  const removed = await context.service.remove(["200", "999"]);
  assert.deepEqual(removed.removed, ["200"]);
  assert.deepEqual(
    removed.state.library.items.map((entry) => entry.id),
    ["100"],
  );
  await assert.rejects(
    fs.stat(path.join(context.libraryRoot, "394360", "200")),
    { code: "ENOENT" },
  );
  assert.deepEqual(
    await fs.readdir(path.join(context.libraryRoot, ".staging")),
    [],
  );
});

test("links are looked up, collections expanded, and library state shown", async (t) => {
  const context = await setup(t);
  context.catalog.set("10", {
    id: "10",
    available: false,
    reason: "no-content",
    title: "Pack",
  });
  context.catalog.set("20", item("20", "2001"));
  context.worker.handlers.collection = (id) =>
    id === "10" ? ["20", "100"] : null;
  await signIn(context);
  await context.service.download(["100"]);
  await settle(context.service);
  const result = await context.service.lookup(
    "https://steamcommunity.com/sharedfiles/filedetails/?id=10\n77",
  );
  assert.deepEqual(
    result.items.map((entry) => [
      entry.id,
      entry.reason,
      entry.children?.map((child) => [
        child.id,
        child.inLibrary,
        child.upToDate,
      ]),
    ]),
    [
      [
        "10",
        "collection",
        [
          ["20", false, false],
          ["100", true, true],
        ],
      ],
      ["77", "not-found", undefined],
    ],
  );
  await assert.rejects(context.service.lookup("nothing here"), {
    code: "DIRECT_INVALID",
  });
});

test("proxy settings reach the worker and library locations are checked", async (t) => {
  const context = await setup(t, {
    flags: { proxyRule: "PROXY 127.0.0.1:7890; DIRECT" },
  });
  await context.service.probeNetwork({ force: true });
  assert.equal(
    context.worker.of("configure").at(-1).proxyUrl,
    "http://127.0.0.1:7890",
  );
  let state = await context.service.getState();
  assert.equal(state.settings.effectiveProxy, "127.0.0.1:7890");
  assert.equal(state.network.country, "SG");
  assert.ok(
    Number.isSafeInteger(context.worker.of("configure").at(-1).logonId),
  );
  assert.ok(context.worker.of("configure").at(-1).logonId > 0);

  context.flags.proxyRule = "SOCKS5 127.0.0.1:7891";
  await context.service.probeNetwork({ force: true });
  assert.equal(context.worker.of("configure").at(-1).proxyUrl, "");
  assert.equal(
    (await context.service.getState()).settings.proxyNote,
    "socks-unsupported",
  );

  state = await context.service.setSettings({
    proxyMode: "manual",
    proxyUrl: "127.0.0.1:1080",
    concurrency: 12,
  });
  assert.deepEqual(
    [
      state.settings.proxyMode,
      state.settings.proxyUrl,
      state.settings.concurrency,
    ],
    ["manual", "http://127.0.0.1:1080", 12],
  );
  await context.service.probeNetwork({ force: true });
  assert.deepEqual(
    (({ proxyUrl, concurrency }) => ({ proxyUrl, concurrency }))(
      context.worker.of("configure").at(-1),
    ),
    { proxyUrl: "http://127.0.0.1:1080", concurrency: 12 },
  );
  await assert.rejects(
    context.service.setSettings({ proxyUrl: "http://user:pass@127.0.0.1:1" }),
    /用户名和密码/,
  );
  await assert.rejects(
    context.service.setSettings({ proxyUrl: "socks5://127.0.0.1:1" }),
    { code: "DIRECT_INVALID" },
  );
  await assert.rejects(
    context.service.setSettings({ proxyMode: "manual", proxyUrl: "" }),
    { code: "DIRECT_INVALID" },
  );
  await assert.rejects(context.service.setSettings({ concurrency: 64 }), {
    code: "DIRECT_INVALID",
  });

  const steamapps = path.join(
    context.directory,
    "SteamLibrary",
    "steamapps",
    "workshop",
    "content",
  );
  await fs.mkdir(steamapps, { recursive: true });
  await assert.rejects(context.service.setLibraryRoot(steamapps), /steamapps/);
  await assert.rejects(
    context.service.setLibraryRoot(path.parse(context.directory).root),
    /根目录/,
  );
  await assert.rejects(
    context.service.setLibraryRoot(path.join(context.directory, "missing")),
    /已存在/,
  );
  const other = path.join(context.directory, "D-drive", "IRONCLAD 下载库");
  await fs.mkdir(other, { recursive: true });
  state = await context.service.setLibraryRoot(other);
  assert.deepEqual(
    [
      state.settings.libraryRoot,
      state.settings.customLibrary,
      state.library.contentRoot,
    ],
    [other, true, path.join(other, "394360")],
  );
  const restarted = context.make();
  t.after(() => restarted.dispose());
  assert.equal((await restarted.getState()).settings.libraryRoot, other);
  assert.equal(
    (await restarted.getState()).settings.proxyUrl,
    "http://127.0.0.1:1080",
  );
  state = await restarted.setLibraryRoot(null);
  assert.equal(state.settings.customLibrary, false);
});

// docs/mod-repository.md 6.2 / 6.4: what the mod repository asks of the library.
test("the repository reads details and library copies, and waits for the newest version", async (t) => {
  const context = await setup(t);
  // Report what is really written, so the size check can pass.
  context.worker.handlers.download = async ({ itemId, manifestId, stagingDir }) => {
    const descriptor = `name="Item ${itemId}"\nversion="${manifestId}"\n`;
    await fs.mkdir(path.join(stagingDir, "common"), { recursive: true });
    await fs.writeFile(path.join(stagingDir, "descriptor.mod"), descriptor);
    await fs.writeFile(path.join(stagingDir, "common", "data.txt"), manifestId);
    return {
      itemId,
      manifestId,
      files: 2,
      bytes: Buffer.byteLength(descriptor) + manifestId.length,
    };
  };
  assert.deepEqual(await context.service.details("100"), {
    id: "100",
    title: "Item 100",
    manifestId: "1001",
    updatedAt: 1700000000,
    size: 10,
  });
  await assert.rejects(context.service.details("404"), {
    code: "DIRECT_UNAVAILABLE",
    message: /找不到/,
  });
  context.catalog.set("500", item("500", "5001", { reason: "collection", available: false }));
  await assert.rejects(context.service.details("500"), /合集/);
  assert.equal(await context.service.libraryEntry("100"), null);
  assert.equal(await context.service.signedIn(), false);
  await assert.rejects(context.service.ensureLatest("100"), {
    code: "DIRECT_NOT_SIGNED_IN",
  });

  await signIn(context);
  const progress = [];
  const first = await context.service.ensureLatest("100", {
    onProgress: (value) => progress.push(value),
  });
  const folder = path.join(context.libraryRoot, "394360", "100");
  assert.equal(first.contentPath, folder);
  assert.equal(first.manifestId, "1001");
  assert.ok(progress.length > 0);
  assert.equal(await context.service.matchesDownload("100"), true);
  assert.equal(context.worker.of("download").length, 1);

  // Current already: nothing to download, and that needs no sign-in.
  await context.service.logout();
  assert.equal((await context.service.ensureLatest("100")).manifestId, "1001");
  assert.equal(context.worker.of("download").length, 1);

  // An edit in the library copy shows up as a size or count change.
  await fs.appendFile(path.join(folder, "common", "data.txt"), "edit");
  assert.equal(await context.service.matchesDownload("100"), false);
  await fs.writeFile(path.join(folder, "common", "data.txt"), "1001");
  assert.equal(await context.service.matchesDownload("100"), true);
  await fs.writeFile(path.join(folder, "extra.txt"), "");
  assert.equal(await context.service.matchesDownload("100"), false);

  // A newer manifest downloads again, once signed in.
  context.catalog.set("100", item("100", "1002", { updatedAt: 1700000500 }));
  await assert.rejects(context.service.ensureLatest("100"), {
    code: "DIRECT_NOT_SIGNED_IN",
  });
  await signIn(context);
  const second = await context.service.ensureLatest("100");
  assert.deepEqual(
    [second.manifestId, second.updatedAt],
    ["1002", 1700000500],
  );
  assert.equal(await fs.readFile(path.join(folder, "common", "data.txt"), "utf8"), "1002");
});

test("a repository wait stops its download when cancelled, and failures keep their code", async (t) => {
  const context = await setup(t);
  await signIn(context);
  let release;
  context.worker.handlers.download = () =>
    new Promise((resolve, reject) => {
      release = () =>
        reject(Object.assign(new Error("下载已取消。"), { code: "DIRECT_CANCELLED" }));
    });
  context.worker.handlers.cancel = () => {
    release?.();
    return { cancelled: true };
  };
  const controller = new AbortController();
  const waiting = context.service.ensureLatest("100", { signal: controller.signal });
  await until(
    async () => (await context.service.getState()).jobs.some((job) => job.stage === "prepare"),
    "download start",
  );
  controller.abort(new Error("stopped by the project page"));
  await assert.rejects(waiting, /stopped by the project page/);
  const state = await settle(context.service);
  assert.equal(state.jobs.at(-1).state, "cancelled");
  assert.deepEqual(state.library.items, []);

  context.worker.handlers.download = async () => {
    throw Object.assign(new Error("没有权限下载这个物品。"), { code: "DIRECT_ACCESS_DENIED" });
  };
  await assert.rejects(context.service.ensureLatest("100"), {
    code: "DIRECT_ACCESS_DENIED",
    message: "没有权限下载这个物品。",
  });
});

test("download failures keep a catalog diagnostic for the UI and repository waits", async (t) => {
  const context = await setup(t);
  await signIn(context);
  const diagnostic = {
    kind: "message",
    key: "分块下载失败：{0}",
    values: [{ kind: "message", key: "等待 {0} 响应超时。", values: ["a.cdn.test"] }],
  };
  context.worker.handlers.download = async () => {
    throw Object.assign(new Error("分块下载失败：等待 a.cdn.test 响应超时。"), {
      code: "DIRECT_NETWORK",
      diagnostic,
    });
  };
  await context.service.download(["100"]);
  let state = await settle(context.service);
  assert.equal(state.jobs.at(-1).error, "分块下载失败：等待 a.cdn.test 响应超时。");
  assert.deepEqual(state.jobs.at(-1).errorDiagnostic, diagnostic);
  await assert.rejects(context.service.ensureLatest("100"), (error) => {
    assert.equal(error.code, "DIRECT_NETWORK");
    assert.deepEqual(error.diagnostic, diagnostic);
    return true;
  });

  // Anything that is not a catalog message is dropped; the text still shows.
  context.worker.handlers.download = async () => {
    throw Object.assign(new Error("下载失败。"), {
      diagnostic: { kind: "message", key: "not in the catalog", values: [] },
    });
  };
  await context.service.download(["100"]);
  state = await settle(context.service);
  assert.equal(state.jobs.at(-1).error, "下载失败。");
  assert.equal(state.jobs.at(-1).errorDiagnostic, null);
});

test("the download library and the mod repository never share a folder", async (t) => {
  const repository = await fs.mkdtemp(path.join(os.tmpdir(), "ironclad-repo-"));
  t.after(() => fs.rm(repository, { recursive: true, force: true }));
  const context = await setup(t, { reservedRoots: [repository] });
  const inside = path.join(repository, "library");
  await fs.mkdir(inside);
  await assert.rejects(context.service.setLibraryRoot(inside), /模组仓库/);
  await assert.rejects(context.service.setLibraryRoot(repository), /模组仓库/);
  const elsewhere = path.join(context.directory, "elsewhere");
  await fs.mkdir(elsewhere);
  assert.equal(
    (await context.service.setLibraryRoot(elsewhere)).settings.libraryRoot,
    elsewhere,
  );
});

test("Chromium proxy rules map to what the worker can tunnel through", () => {
  assert.deepEqual(proxyFromRule("PROXY proxy.local:3128;DIRECT"), {
    url: "http://proxy.local:3128",
    note: null,
  });
  assert.deepEqual(proxyFromRule(""), { url: "", note: null });
  assert.deepEqual(proxyFromRule("HTTPS secure.local:443"), {
    url: "",
    note: "https-unsupported",
  });
  assert.deepEqual(proxyFromRule("PROXY a/b"), { url: "", note: "invalid" });
});
