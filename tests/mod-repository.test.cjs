"use strict";

// docs/mod-repository.md 6: the mod repository is a folder the user picks. New
// projects live there under readable names, swaps keep their bookkeeping out of
// sight, deleting works across drives, and "收入仓库" copies library downloads as
// known originals.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createModProjectService } = require("../electron/mod-projects.cjs");
const {
  createModProjectUpstream,
} = require("../electron/mod-project-upstream.cjs");
const {
  createModProjectController,
} = require("../electron/mod-project-controller.cjs");
const modRemoval = require("../electron/mod-removal.cjs");

const descriptor = 'name="Original"\nversion="1"\nremote_file_id="5"\n';

async function fixture(t, options = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ironclad-repo-"));
  t.after(() =>
    fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }),
  );
  const userData = path.join(root, "Hearts of Iron IV");
  const storageDirectory = path.join(root, "launcher", "mod-projects");
  const repository = path.join(root, "D-drive", "HOI4 Mods");
  const source = path.join(root, "source");
  const write = async (filename, bytes) => {
    await fs.mkdir(path.dirname(filename), { recursive: true });
    await fs.writeFile(filename, bytes);
    return filename;
  };
  await write(path.join(source, "descriptor.mod"), descriptor);
  await write(path.join(source, "common", "a.txt"), "one\ntwo\n");
  await fs.mkdir(repository, { recursive: true });
  const make = (extra = {}) =>
    createModProjectService({
      storageDirectory,
      getUserDataPath: async () => userData,
      ...options,
      ...extra,
    });
  const service = make();
  const create = (input = {}) =>
    service.create({
      name: "我的二改",
      sourcePath: source,
      upstreamRef: null,
      baselineKnown: false,
      ...input,
    });
  return {
    root,
    userData,
    storageDirectory,
    repository,
    source,
    write,
    make,
    service,
    create,
  };
}

const visible = async (directory) =>
  (await fs.readdir(directory)).filter((name) => name !== ".ironclad").sort();

test("new projects get readable, unique folders in the repository; older ones stay put", async (t) => {
  const f = await fixture(t);
  const legacy = await f.create({ name: "Before" });
  assert.equal(
    legacy.workPath,
    path.join(f.userData, "mod", `ironclad_project_${legacy.id}`),
  );
  assert.equal(legacy.inRepository, false);

  assert.deepEqual(await f.service.getRepository(), {
    root: null,
    available: false,
  });
  await f.service.setRepository(f.repository);
  const first = await f.create();
  assert.equal(first.workPath, path.join(f.repository, "我的二改"));
  assert.equal(first.inRepository, true);
  assert.equal(first.modId, `local:ironclad_project_${first.id}.mod`);
  // The registration stays in the game's mod folder and points at the repository.
  const registration = await fs.readFile(first.descriptorPath, "utf8");
  assert.equal(
    path.dirname(first.descriptorPath),
    path.join(f.userData, "mod"),
  );
  assert.match(
    registration,
    new RegExp(
      `^path="${first.workPath.replace(/\\/g, "/").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"$`,
      "m",
    ),
  );
  assert.equal(
    await fs.readFile(path.join(first.workPath, "common", "a.txt"), "utf8"),
    "one\ntwo\n",
  );

  const second = await f.create();
  assert.equal(path.basename(second.workPath), "我的二改 (2)");
  await fs.mkdir(path.join(f.repository, "MY MOD"));
  const differentCase = await f.create({ name: "my mod" });
  assert.equal(path.basename(differentCase.workPath), "my mod (2)");
  const unsafe = await f.create({ name: 'a<b>:c?"d|e*' });
  assert.equal(path.basename(unsafe.workPath), "a b c d e");
  const reserved = await f.create({ name: "CON" });
  assert.equal(path.basename(reserved.workPath), "mod-" + reserved.id.slice(0, 8));
  const dots = await f.create({ name: "... ." });
  assert.equal(path.basename(dots.workPath), "mod-" + dots.id.slice(0, 8));
  const long = await f.create({ name: "长".repeat(120) });
  assert.equal(Array.from(path.basename(long.workPath)).length, 80);

  // Projects created before keep working where they are.
  const listed = (await f.service.list()).projects;
  assert.equal(
    listed.find((item) => item.id === legacy.id).workPath,
    legacy.workPath,
  );
  assert.deepEqual(await visible(f.repository), [
    "MY MOD",
    "a b c d e",
    "mod-" + dots.id.slice(0, 8),
    "mod-" + reserved.id.slice(0, 8),
    "my mod (2)",
    "我的二改",
    "我的二改 (2)",
    "长".repeat(80),
  ].sort());
});

test("swaps of repository projects stage and keep old trees under .ironclad", async (t) => {
  const f = await fixture(t);
  await f.service.setRepository(f.repository);
  const project = await f.create({
    upstreamRef: { provider: "workshop", remoteId: "5", modId: "workshop:5" },
    baselineKnown: true,
  });
  const candidate = path.join(f.root, "candidate");
  await fs.cp(f.source, candidate, { recursive: true });
  await f.write(path.join(candidate, "common", "a.txt"), "one\ntwo\nthree\n");
  await f.service.captureCandidate(project.id, {
    sourcePath: candidate,
    upstreamRef: project.upstreamRef,
  });
  const plan = await f.service.prepareMerge(project.id);
  await f.service.applyMerge(
    project.id,
    plan.id,
    plan.entries
      .filter((entry) => entry.upstreamChanged)
      .map((entry) => ({ path: entry.path, choice: "upstream" })),
  );
  assert.equal(
    await fs.readFile(path.join(project.workPath, "common", "a.txt"), "utf8"),
    "one\ntwo\nthree\n",
  );
  assert.deepEqual(await visible(f.repository), ["我的二改"]);
  const kept = await fs.readdir(
    path.join(f.repository, ".ironclad", project.id),
  );
  assert.equal(kept.length, 1);
  assert.match(kept[0], /^previous-[0-9a-f-]{36}$/);
});

for (const phase of ["prepared", "old-moved", "work-installed"]) {
  test(`an interrupted repository swap at ${phase} recovers on the next start`, async (t) => {
    let armed = false;
    const f = await fixture(t, {
      transactionObserver: async (at) => {
        if (armed && at === phase) throw new Error("interrupted");
      },
    });
    await f.service.setRepository(f.repository);
    const project = await f.create();
    const checkpoint = await f.service.checkpoint(project.id, "one");
    await f.write(path.join(project.workPath, "common", "a.txt"), "edited\n");
    armed = true;
    await assert.rejects(
      f.service.restore(
        project.id,
        checkpoint.snapshots.find((item) => item.name === "one").id,
      ),
      /interrupted/,
    );
    const reopened = f.make({ transactionObserver: undefined });
    const recovered = await reopened.get(project.id);
    assert.equal(recovered.history.at(-1).type, "restored");
    assert.equal(
      await fs.readFile(path.join(project.workPath, "common", "a.txt"), "utf8"),
      "one\ntwo\n",
    );
    assert.deepEqual(await visible(f.repository), ["我的二改"]);
    const control = await fs.readdir(
      path.join(f.repository, ".ironclad", project.id),
    );
    assert.ok(control.every((name) => name.startsWith("previous-")));
  });
}

test("the repository must be a real, writable folder away from Steam, launcher data and the library", async (t) => {
  const library = path.join(os.tmpdir(), "ironclad-library-" + process.pid);
  const f = await fixture(t, { reservedRoots: async () => [library] });
  const reject = (target, pattern) =>
    assert.rejects(f.service.setRepository(target), pattern);
  await reject(path.parse(f.root).root, /磁盘根目录/);
  const steam = path.join(f.root, "Steam", "steamapps", "mods");
  await fs.mkdir(steam, { recursive: true });
  await reject(steam, /Steam/);
  await fs.mkdir(path.join(f.storageDirectory, "inside"), { recursive: true });
  await reject(path.join(f.storageDirectory, "inside"), /启动器自己的数据目录/);
  await reject(path.dirname(f.storageDirectory), /启动器自己的数据目录/);
  await reject(path.join(library, "repository"), /下载库/);
  await reject(path.join(f.root, "missing"), /不存在/);
  await fs.symlink(f.repository, path.join(f.root, "link"), "dir");
  await reject(path.join(f.root, "link"), /链接/);
  await reject("relative/folder", /绝对路径/);

  await f.service.setRepository(f.repository);
  const other = path.join(f.root, "E-drive", "Mods");
  await fs.mkdir(other, { recursive: true });
  await f.service.setRepository(other);
  await f.service.setRepository(null);
  assert.deepEqual(await f.service.getRepository(), {
    root: null,
    available: false,
  });
  // Earlier folders stay known to the trash.
  assert.deepEqual(await f.service.repositoryRoots(), [other, f.repository]);

  // A damaged settings file reads as "not chosen" and the next choice replaces it.
  await fs.writeFile(path.join(f.storageDirectory, "repository.json"), "{oops");
  assert.equal((await f.service.getRepository()).root, null);
  assert.equal((await f.service.setRepository(other)).root, other);

  // A repository that disappeared stops new projects before any copy.
  await fs.rm(other, { recursive: true });
  assert.equal((await f.service.getRepository()).available, false);
  await assert.rejects(f.create(), {
    code: "PROJECT_REPOSITORY_MISSING",
  });
  assert.deepEqual(
    await fs
      .readdir(path.join(f.storageDirectory, "projects"))
      .catch(() => []),
    [],
  );
});

test("deleting a repository project on another drive copies, checks and the trash puts it back", async (t) => {
  const crossDrive = (from, to) => {
    const repository = (value) => value.includes(`${path.sep}D-drive${path.sep}`);
    if (repository(from) !== repository(to))
      throw Object.assign(new Error("cross-device link not permitted"), {
        code: "EXDEV",
      });
    return fs.rename(from, to);
  };
  const f = await fixture(t, { renameDirectory: crossDrive });
  await f.service.setRepository(f.repository);
  const project = await f.create();
  await f.write(path.join(project.workPath, "common", "mine.txt"), "my edit\n");
  const removed = await f.service.remove(project.id);
  assert.ok(removed.trashId);
  await assert.rejects(fs.stat(project.workPath), { code: "ENOENT" });
  await assert.rejects(fs.stat(path.join(f.repository, ".ironclad")), {
    code: "ENOENT",
  });
  const trash = path.join(f.userData, "ironclad-mod-trash", removed.trashId);
  assert.equal(
    await fs.readFile(path.join(trash, "content", "common", "mine.txt"), "utf8"),
    "my edit\n",
  );
  const manifest = JSON.parse(
    await fs.readFile(path.join(trash, "manifest.json"), "utf8"),
  );
  assert.equal(manifest.entries[0].originalPath, project.workPath);

  // The trash only offers it back when it knows the repository folder.
  const without = await modRemoval.listTrash({ userData: f.userData });
  assert.equal(without[0].restorable, false);
  const roots = await f.service.repositoryRoots();
  const listed = await modRemoval.listTrash({ userData: f.userData, roots });
  assert.equal(listed[0].restorable, true);
  assert.ok(listed[0].locations.includes(project.workPath));
  const result = await modRemoval.restoreTrash({
    userData: f.userData,
    id: removed.trashId,
    roots,
    fileOps: { rename: crossDrive },
  });
  assert.ok(result.restored.includes(project.workPath));
  assert.equal(
    await fs.readFile(path.join(project.workPath, "common", "mine.txt"), "utf8"),
    "my edit\n",
  );
  assert.ok(await fs.stat(project.descriptorPath));
  await assert.rejects(fs.stat(trash), { code: "ENOENT" });
});

test("backups leave the repository path behind; an import lands in the current repository", async (t) => {
  const f = await fixture(t);
  await f.service.setRepository(f.repository);
  const project = await f.create();
  const backup = path.join(f.root, "exports", "backup.zip");
  await f.service.exportProject(project.id, backup);
  const imported = await f.service.importProject(backup);
  assert.equal(imported.workPath, path.join(f.repository, "我的二改 (2)"));
  assert.notEqual(imported.id, project.id);
  await f.service.setRepository(null);
  const outside = await f.service.importProject(backup);
  assert.equal(
    outside.workPath,
    path.join(f.userData, "mod", `ironclad_project_${outside.id}`),
  );
});

// ---- 收入仓库 and the upstream through the download library ---------------------------

function libraryFake(f) {
  const contentRoot = path.join(f.root, "library", "394360");
  const entries = new Map();
  const calls = [];
  const library = {
    calls,
    entries,
    verified: true,
    latest: new Map(),
    signedIn: true,
    async put(id, manifestId, files, updatedAt = 1700000000) {
      const folder = path.join(contentRoot, id);
      const next = folder + ".next";
      await fs.rm(next, { recursive: true, force: true });
      for (const [name, text] of Object.entries(files))
        await f.write(path.join(next, ...name.split("/")), text);
      await fs.rm(folder, { recursive: true, force: true });
      await fs.rename(next, folder);
      entries.set(id, {
        title: "Library " + id,
        manifestId,
        updatedAt,
        bytes: 1,
        files: 1,
      });
    },
    async details(id) {
      calls.push(["details", id]);
      const latest = library.latest.get(id);
      if (!latest)
        throw Object.assign(new Error("找不到这个创意工坊物品。"), {
          code: "DIRECT_UNAVAILABLE",
        });
      return { id, title: "Item " + id, size: 1, ...latest };
    },
    async libraryEntry(id) {
      const entry = entries.get(id);
      return entry
        ? { id, contentPath: path.join(contentRoot, id), ...entry }
        : null;
    },
    async matchesDownload() {
      return library.verified;
    },
    async ensureLatest(id, { signal, onProgress } = {}) {
      calls.push(["ensureLatest", id]);
      const latest = library.latest.get(id);
      if (entries.get(id)?.manifestId !== latest.manifestId) {
        if (!library.signedIn)
          throw Object.assign(new Error("请先登录 Steam 账号。"), {
            code: "DIRECT_NOT_SIGNED_IN",
          });
        signal?.throwIfAborted();
        onProgress?.({ stage: "download", done: 5, total: 10 });
        await library.put(id, latest.manifestId, latest.files, latest.updatedAt);
      }
      return library.libraryEntry(id);
    },
  };
  return { library, contentRoot };
}

async function repositoryFixture(t, { steamConnected = false } = {}) {
  const f = await fixture(t);
  const { library, contentRoot } = libraryFake(f);
  await library.put("5", "5001", {
    "descriptor.mod": 'name="Library Five"\nremote_file_id="5"\n',
    "common/a.txt": "library one\n",
  });
  const steamFolder = path.join(
    f.root,
    "Steam",
    "steamapps",
    "workshop",
    "content",
    "394360",
    "6",
  );
  await f.write(path.join(steamFolder, "descriptor.mod"), 'name="Steam Six"\n');
  const localFolder = path.join(f.userData, "mod", "own");
  await f.write(path.join(localFolder, "descriptor.mod"), 'name="Own"\n');
  const settings = {
    activePlaysetId: "main",
    playsets: [
      {
        id: "main",
        name: "Main",
        modIds: ["workshop:5", "workshop:6"],
        modOrder: ["workshop:6", "workshop:5", "local:own.mod"],
        modReferences: [],
      },
    ],
  };
  const state = {
    paths: { userData: f.userData },
    settings,
    mods: [
      {
        id: "workshop:5",
        name: "Library Five",
        source: "workshop",
        origin: "library",
        remoteId: "5",
        available: true,
        contentPath: path.join(contentRoot, "5"),
        descriptorPath: path.join(contentRoot, "5", "descriptor.mod"),
      },
      {
        id: "workshop:6",
        name: "Steam Six",
        source: "workshop",
        remoteId: "6",
        available: true,
        contentPath: steamFolder,
        descriptorPath: path.join(steamFolder, "descriptor.mod"),
      },
      {
        id: "local:own.mod",
        name: "Own",
        source: "local",
        remoteId: null,
        available: true,
        contentPath: localFolder,
        descriptorPath: path.join(localFolder, "descriptor.mod"),
      },
    ],
  };
  const steamCalls = [];
  const steam = {
    async call(method, ...args) {
      steamCalls.push([method, ...args]);
      if (method === "getState") return { connected: steamConnected };
      if (method === "getItem")
        return {
          installed: true,
          needsUpdate: false,
          downloading: false,
          pending: false,
          updatedAt: 1600000000,
          account: { steamId: "1" },
          installation: { folder: steamFolder },
        };
      throw new Error("unexpected Steam call " + method);
    },
  };
  let capturing = null;
  const upstream = createModProjectUpstream({
    projects: f.service,
    getLauncherState: async () => state,
    steam,
    library,
    assertOperationAllowed: () => {
      if (upstream.isCapturing()) capturing = true;
    },
  });
  const launcher = {
    getState: async () => state,
    saveSettings: async (patch) => {
      Object.assign(settings, patch);
      return state;
    },
  };
  const controller = createModProjectController({
    projects: f.service,
    upstream,
    launcher,
    chooseOpen: async () => null,
    chooseSave: async () => null,
    openPath: async () => "",
  });
  await f.service.setRepository(f.repository);
  return {
    ...f,
    library,
    contentRoot,
    state,
    settings,
    steamCalls,
    upstream,
    controller,
    steamFolder,
    wasCapturing: () => capturing,
  };
}

test("收入仓库: library downloads are known originals, the rest unknown, and the playset switches in place", async (t) => {
  const f = await repositoryFixture(t);
  f.library.latest.set("5", { manifestId: "5001", updatedAt: 1700000000 });
  const result = await f.controller.adoptMods({
    modIds: ["workshop:5", "workshop:6", "local:own.mod", "workshop:404"],
  });
  const byMod = new Map(result.results.map((item) => [item.modId, item]));
  assert.deepEqual(
    ["workshop:5", "workshop:6", "local:own.mod"].map((id) => [
      byMod.get(id).ok,
      byMod.get(id).baselineKnown,
      byMod.get(id).from,
    ]),
    [
      [true, true, "library"],
      [true, false, "steam"],
      [true, false, "local"],
    ],
  );
  assert.equal(byMod.get("workshop:404").ok, false);
  assert.match(byMod.get("workshop:404").error, /未找到/);
  assert.deepEqual(await visible(f.repository), [
    "Library Five",
    "Own",
    "Steam Six",
  ]);
  const projects = (await f.service.list()).projects;
  const five = projects.find((item) => item.name === "Library Five");
  assert.deepEqual(five.upstreamRef, {
    provider: "workshop",
    remoteId: "5",
    modId: "workshop:5",
    revision: "5001",
    updatedAt: 1700000000,
  });
  assert.equal(five.baselineKnown, true);
  assert.equal(
    projects.find((item) => item.name === "Steam Six").upstreamRef.modId,
    "workshop:6",
  );
  assert.equal(projects.find((item) => item.name === "Own").upstreamRef, null);
  // Same places, same enabled state; the library copy itself is untouched.
  const main = f.settings.playsets[0];
  const projectId = (name) => projects.find((item) => item.name === name).modId;
  assert.deepEqual(main.modOrder, [
    projectId("Steam Six"),
    projectId("Library Five"),
    projectId("Own"),
  ]);
  assert.deepEqual(main.modIds, [
    projectId("Steam Six"),
    projectId("Library Five"),
  ]);
  assert.deepEqual(result.replaced, [
    "workshop:6",
    "workshop:5",
    "local:own.mod",
  ]);
  assert.equal(
    await fs.readFile(path.join(f.contentRoot, "5", "common", "a.txt"), "utf8"),
    "library one\n",
  );
});

test("收入仓库: an edited library copy is an unknown baseline; Steam's folder is known only with the client", async (t) => {
  const f = await repositoryFixture(t, { steamConnected: true });
  f.library.verified = false;
  const result = await f.controller.adoptMods({
    modIds: ["workshop:5", "workshop:6"],
  });
  assert.deepEqual(
    result.results.map((item) => [item.modId, item.baselineKnown]),
    [
      ["workshop:5", false],
      ["workshop:6", true],
    ],
  );
  assert.ok(f.steamCalls.some(([method]) => method === "getItem"));
  // A project is not adopted twice.
  const project = (await f.service.list()).projects[0];
  f.state.mods.push({
    id: project.modId,
    name: project.name,
    source: "local",
    projectId: project.id,
    available: true,
    contentPath: project.workPath,
    descriptorPath: path.join(project.workPath, "descriptor.mod"),
  });
  const again = await f.controller.adoptMods({ modIds: [project.modId] });
  assert.equal(again.results[0].ok, false);
});

test("a library copy swapped during the copy is refused", async (t) => {
  const f = await repositoryFixture(t);
  const source = await f.upstream.adoptionSource("workshop:5");
  await source.checkSource();
  await f.library.put("5", "5002", {
    "descriptor.mod": 'name="Library Five"\nremote_file_id="5"\n',
  });
  await assert.rejects(source.checkSource(), /被替换/);
});

test("author updates come through the download library without the Steam client", async (t) => {
  const f = await repositoryFixture(t);
  f.library.latest.set("5", { manifestId: "5001", updatedAt: 1700000000 });
  await f.controller.adoptMods({ modIds: ["workshop:5"] });
  const project = (await f.service.list()).projects[0];

  assert.equal((await f.upstream.check(project.id)).changed, false);
  f.library.latest.set("5", {
    manifestId: "5002",
    updatedAt: 1700000900,
    files: {
      "descriptor.mod": 'name="Library Five"\nremote_file_id="5"\n',
      "common/a.txt": "library two\n",
    },
  });
  const checked = await f.upstream.check(project.id);
  assert.deepEqual(
    [checked.via, checked.changed, checked.revision, checked.inLibrary],
    ["library", true, "5002", false],
  );

  await f.upstream.start(project.id);
  const { job } = await f.upstream.settled();
  assert.equal(job.status, "succeeded", job.error);
  assert.equal(f.wasCapturing(), true);
  assert.equal(f.steamCalls.length, 0);
  const updated = await f.service.get(project.id);
  assert.ok(updated.candidateSnapshotId);
  assert.deepEqual(updated.history.at(-1).upstreamRef, {
    provider: "workshop",
    remoteId: "5",
    modId: "workshop:5",
    revision: "5002",
    updatedAt: 1700000900,
  });
  const plan = await f.service.prepareMerge(project.id);
  assert.deepEqual(
    plan.entries
      .filter((entry) => entry.upstreamChanged)
      .map((entry) => [entry.path, entry.status]),
    [["common/a.txt", "upstream-only"]],
  );
});

test("without a sign-in the fetch uses a running Steam client, and otherwise says how to sign in", async (t) => {
  const f = await repositoryFixture(t);
  f.library.latest.set("5", { manifestId: "5001", updatedAt: 1700000000 });
  await f.controller.adoptMods({ modIds: ["workshop:5"] });
  const project = (await f.service.list()).projects[0];
  f.library.latest.set("5", { manifestId: "5003", updatedAt: 1700001000, files: {} });
  f.library.signedIn = false;
  await f.upstream.start(project.id);
  let { job } = await f.upstream.settled();
  assert.equal(job.status, "failed");
  assert.match(job.error, /启动器下载.*登录|打开 Steam 客户端/);

  // With the client running, the old Steam path takes over.
  const g = await repositoryFixture(t, { steamConnected: true });
  g.library.latest.set("5", { manifestId: "5001", updatedAt: 1700000000 });
  await g.controller.adoptMods({ modIds: ["workshop:5"] });
  const other = (await g.service.list()).projects[0];
  g.library.latest.set("5", { manifestId: "5003", updatedAt: 1700001000, files: {} });
  g.library.signedIn = false;
  await g.upstream.start(other.id);
  ({ job } = await g.upstream.settled());
  assert.ok(g.steamCalls.some(([method]) => method === "getItem"));
});
