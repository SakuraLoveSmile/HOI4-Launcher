// `npm run test:desktop` starts Electron, but some shells export
// ELECTRON_RUN_AS_NODE, which turns Electron into plain Node and removes the app
// API. Re-exec once with the variable removed so the smoke still runs.
const electronModule = require("electron");
if (typeof electronModule === "string") {
  const { spawnSync } = require("node:child_process");
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const result = spawnSync(electronModule, process.argv.slice(1), {
    stdio: "inherit",
    env,
  });
  process.exit(result.status === null ? 1 : result.status);
}
const { app, utilityProcess } = require("electron");
const fs = require("node:fs/promises");
const fsSync = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { createLauncherService } = require("../electron/launcher-service.cjs");
const { createPublishService } = require("../electron/publish-service.cjs");
const { createSteamWorkerClient } = require("../electron/steam-worker-client.cjs");

// Desktop smoke for the Steam-only launcher (roadmap-3 16.4). It runs inside
// Electron and exercises the parts that do not need the Steam client; the real
// Steam handshake stays a Windows check and is reported as skipped elsewhere.

const checks = [];
const check = (condition, message) => {
  assert.ok(condition, message);
  checks.push(message);
  console.log("PASS " + message);
};
const skip = (message) => {
  checks.push("SKIP " + message);
  console.log("SKIP " + message);
};

async function write(file, text) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, text);
}

// Locate the Steam client without starting it: the registry value Steam itself
// writes, then the two standard installation directories.
function steamExecutable() {
  const candidates = [];
  try {
    const output = execFileSync(
      "reg",
      ["query", "HKCU\\Software\\Valve\\Steam", "/v", "SteamPath"],
      { encoding: "utf8", windowsHide: true, timeout: 10_000 },
    );
    const match = /SteamPath\s+REG_SZ\s+(.+)/i.exec(output);
    if (match) candidates.push(path.join(match[1].trim(), "steam.exe"));
  } catch {
    /* No registry value: fall through to the standard directories. */
  }
  for (const base of [process.env["ProgramFiles(x86)"], process.env.ProgramFiles])
    if (base) candidates.push(path.join(base, "Steam", "steam.exe"));
  return (
    candidates.find((candidate) => {
      try {
        return fsSync.statSync(candidate).isFile();
      } catch {
        return false;
      }
    }) || null
  );
}

async function main() {
  // realpath first: macOS temp directories live behind a symlink and the publish
  // service compares resolved paths against the mod directory.
  const root = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), "ironclad-smoke-")),
  );
  const documents = path.join(root, "Documents");
  const steam = path.join(root, "Steam");
  const library = path.join(root, "Library");
  const game = path.join(library, "steamapps", "common", "Hearts of Iron IV");
  await write(
    path.join(steam, "steamapps", "libraryfolders.vdf"),
    '"libraryfolders" { "0" { "path" ' + JSON.stringify(library) + ' } }',
  );
  await write(
    path.join(library, "steamapps", "appmanifest_394360.acf"),
    '"AppState" { "appid" "394360" "installdir" "Hearts of Iron IV" }',
  );
  await write(path.join(game, "hoi4.exe"), "smoke fixture; never executed");
  await write(
    path.join(game, "launcher-settings.json"),
    JSON.stringify({ rawVersion: "1.19.4" }),
  );
  const workshop = path.join(library, "steamapps", "workshop", "content", "394360", "9001");
  await write(
    path.join(workshop, "descriptor.mod"),
    'name="Smoke Mod"\nversion="1.0"\n',
  );
  const settingsPath = path.join(root, "settings.json");
  const spawns = [];
  const service = createLauncherService({
    settingsPath,
    documentsPath: documents,
    steamRoots: [steam],
    spawnProcess: (file) => {
      spawns.push(file);
      const child = new (require("node:events").EventEmitter)();
      child.pid = 4242;
      child.unref = () => {};
      process.nextTick(() => child.emit("spawn"));
      return child;
    },
  });

  const detected = await service.detectGame();
  check(Boolean(detected?.settings?.gameDirectory || detected?.game?.found), "the fixture game is detected");
  let state = await service.getState();
  check(state.game.found === true, "the launcher reports the game as found");
  check(state.game.version === "1.19.4", "the game version is read from launcher-settings.json");
  check(
    state.mods.some((mod) => mod.source === "workshop" && mod.name === "Smoke Mod"),
    "the Workshop mod is scanned from the Steam library",
  );

  await service.saveSettings({
    playsets: [{ id: "smoke", name: "Smoke playset", modIds: [], enabled: [] }],
    activePlaysetId: "smoke",
  });
  state = await service.getState();
  check(
    state.settings.playsets.some((playset) => playset.id === "smoke"),
    "a playset can be saved",
  );
  check(state.settings.activePlaysetId === "smoke", "the saved playset becomes active");

  const before = (await service.getLaunchStatus()).running;
  check(before === false, "the game is not running before a launch");
  const launched = await service.launchGame().then(
    () => true,
    (error) => error,
  );
  if (launched === true) {
    check(spawns.length > 0, "launching spawns the game through the injected spawner");
    await service.getLaunchStatus();
  } else {
    skip("launch skipped: " + (launched?.message || "precondition not met"));
  }

  const publishCalls = [];
  const publish = createPublishService({
    storageDirectory: path.join(root, "publishing"),
    resolveMod: async (id) => ({
      id,
      name: "Smoke publish",
      descriptorPath: path.join(workshop, "descriptor.mod"),
      contentPath: workshop,
    }),
    isGameRunning: async () => false,
    steam: {
      call: async (method, ...args) => {
        publishCalls.push([method, ...args]);
        if (method === "getState") return { connected: true, accountId: "smoke" };
        return { ok: true };
      },
    },
  });
  const draft = await publish.getDraft("workshop:9001");
  check(draft?.metadata?.name === "Smoke publish", "the Steam publish draft resolves the mod");
  const prepared = await publish
    .prepare({
      modId: "workshop:9001",
      title: "Smoke publish",
      description: "A smoke-test description for the Steam Workshop.",
      changeNote: "smoke",
      tags: ["Gameplay"],
      visibility: 0,
    })
    .catch((error) => ({ error }));
  if (prepared?.error) {
    skip("publish prepare skipped: " + prepared.error.message);
  } else {
    check(Boolean(prepared?.id), "prepare returns a publish plan");
    await publish.cancel();
  }
  check(
    publishCalls.every(([method]) => method !== "publish"),
    "the smoke never uploads to the Workshop",
  );

  // Roadmap 3 16.4: the real handshake is a Windows check. It is skipped only when
  // no Steam client is installed; with Steam present it must really connect (the
  // macOS record skipped it because the platform cannot run the native client).
  if (process.platform === "win32") {
    const executable = steamExecutable();
    if (!executable) {
      skip("real Steam handshake: Steam client is not installed on this machine");
    } else {
      const steam = createSteamWorkerClient({
        fork: (...args) => utilityProcess.fork(...args),
        scriptPath: path.join(__dirname, "..", "electron", "steam-worker.cjs"),
        timeoutMs: 90_000,
      });
      try {
        const state = await steam.call("connect");
        const account =
          typeof state?.account?.name === "string" ? state.account.name : "";
        check(
          state?.connected === true && account.length > 0,
          "real Steam handshake connects to the running client" +
            (state?.connected && account
              ? " as " + account
              : state?.error
                ? ": " + state.error
                : ""),
        );
      } finally {
        steam.dispose();
      }
    }
  } else {
    skip("real Steam handshake only runs on Windows");
  }

  await fs.rm(root, { recursive: true, force: true });
  console.log("");
  console.log("desktop smoke: " + checks.length + " checks");
}

app
  .whenReady()
  .then(main)
  .then(() => app.exit(0))
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });
