"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { spawn, execFile } = require("node:child_process");
const { createLaunchRecords } = require("./launch-records.cjs");
const { computeChanges } = require("./launch-changes.cjs");
const { promisify } = require("node:util");
const { randomUUID } = require("node:crypto");
const gameSupport = require("./game-support.cjs");
const playsetTransfer = require("./playset-transfer.cjs");
const maintenance = require("./maintenance-service.cjs");
const modAuthoring = require("./mod-authoring.cjs");
const { createModThumbnails } = require("./mod-thumbnails.cjs");
const instances = require("./game-instances.cjs");
const gameDiscovery = require("./game-discovery.cjs");
const modRemoval = require("./mod-removal.cjs");
const { captureEnvironment } = require("./launch-environment.cjs");
const { mapSystemLanguage } = require("./system-language.cjs");
// Shared with the renderer so the import path and the copy/rename dialogs cannot drift
// apart on what counts as a taken name.
const { uniquePlaysetName } = require("../src/playset-name.mjs");

const execFileAsync = promisify(execFile);
const MANAGED_MARKER = "# Managed by IRONCLAD.\n";
// Enough overlap to hide per-file latency without flooding the disk queue.
const MOD_SCAN_CONCURRENCY = 16;
const DELETE_CHECK_CONCURRENCY = 8;
const LAUNCHER_LANGUAGES = new Set([
  "en",
  "de",
  "es",
  "fr",
  "ja",
  "ko",
  "pl",
  "pt",
  "ru",
  "tr",
  "zh-hans",
  "zh-hant",
]);
const DEFAULT_SETTINGS = {
  schemaVersion: 2,
  gameDirectory: "",
  launchMode: "normal",
  playsets: [{ id: "default", name: "默认预设", modIds: [] }],
  activePlaysetId: "default",
  disabledDlcIds: null,
  gameOptions: {},
  modDisplayNames: {},
  // Desktop switches (contract 13.4) are not part of the stored defaults: an older
  // profile keeps exactly what it had, and readers use the defaults in
  // `DESKTOP_PREFERENCE_DEFAULTS` below.
  launcherPreferences: { closeOnLaunch: false, language: "zh-hans" },
};
// The default above is what an existing profile falls back to when it has no saved
// language. A *fresh* profile follows the operating system instead — see
// `systemLanguage` in createLauncherService, which the host supplies from
// `app.getLocale()`. Without it every new user saw a Chinese UI regardless of their
// system language (round 28 measured --lang=de-DE / en-US / ja-JP all opening in 总览).

// Desktop integration defaults (contract 13.4). Kept out of DEFAULT_SETTINGS so an
// existing profile is not rewritten just because the launcher learned new switches.
const DESKTOP_PREFERENCE_DEFAULTS = Object.freeze({
  trayWhileRunning: false,
  restoreOnGameExit: true,
  notifyCrash: true,
  notifyUpdates: true,
  notifyReady: true,
  // Onboarding switches (contract 15.3). "already onboarded" is the safe default for
  // an existing profile that predates the wizard.
  onboardingCompleted: true,
  checkWorkshopBeforeLaunch: true,
  autoAddSubscribed: false,
});

const clone = (value) => JSON.parse(JSON.stringify(value));
const forward = (value) => value.replace(/\\/g, "/");
const dlcKey = (value) => forward(value).toLowerCase();
const canonical = (value) => path.resolve(value).toLowerCase();
const quoted = (value) =>
  '"' +
  forward(value)
    .replace(/"/g, '\\"')
    .replace(/[\r\n]/g, "") +
  '"';
const isObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

async function exists(target, type = "any") {
  try {
    const stat = await fs.stat(target);
    return type === "file"
      ? stat.isFile()
      : type === "directory"
        ? stat.isDirectory()
        : true;
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return false;
    throw error;
  }
}

async function readOptional(target) {
  try {
    return await fs.readFile(target, "utf8");
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return null;
    throw error;
  }
}

// A large local library is mostly independent file reads. Keep same-order results
// while overlapping the I/O instead of paying one round trip per mod.
async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  let failed = false;
  let failure;
  const runners = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (!failed) {
        const index = next++;
        if (index >= items.length) return;
        try {
          results[index] = await worker(items[index], index);
        } catch (error) {
          failed = true;
          failure = error;
          return;
        }
      }
    },
  );
  await Promise.all(runners);
  if (failed) throw failure;
  return results;
}

async function atomicWrite(target, text) {
  await fs.mkdir(path.dirname(target), { recursive: true });
  const temp = target + ".tmp-" + randomUUID();
  try {
    await fs.writeFile(temp, text, { flag: "wx" });
    await fs.rename(temp, target);
  } finally {
    await fs.unlink(temp).catch(() => {});
  }
}

// Both Valve KeyValues and Paradox descriptors use quoted strings and braces.
// Keep assignment spans so workshop descriptors retain replace_path/dependencies.
function parseDocument(text) {
  const tokens = [];
  const re = /#[^\r\n]*|\/\/[^\r\n]*|"(?:\\.|[^"\\])*"|[{}=]|[^\s{}="#]+/g;
  for (const match of text.matchAll(re)) {
    if (match[0].startsWith("#") || match[0].startsWith("//")) continue;
    const raw = match[0];
    const value = raw.startsWith('"')
      ? raw.slice(1, -1).replace(/\\(["\\])/g, "$1")
      : raw;
    tokens.push({ value, start: match.index, end: match.index + raw.length });
  }
  const assignments = [];
  for (let i = 0; i < tokens.length; ) {
    const key = tokens[i++];
    if (["{", "}", "="].includes(key.value)) continue;
    if (tokens[i]?.value === "=") i++;
    const first = tokens[i++];
    if (!first) break;
    let end = first.end;
    let value = first.value;
    if (first.value === "{") {
      const block = [];
      let depth = 1;
      while (i < tokens.length && depth > 0) {
        const token = tokens[i++];
        end = token.end;
        if (token.value === "{") depth++;
        if (token.value === "}") depth--;
        if (depth > 0) block.push(token.value);
      }
      value = block;
    }
    assignments.push({ key: key.value, value, start: key.start, end });
  }
  return {
    assignments,
    get(key) {
      return assignments.findLast((item) => item.key === key)?.value;
    },
  };
}

function normalizeProfileSettings(input) {
  if (!isObject(input)) throw new Error("启动器设置格式无效。");
  input = { ...clone(DEFAULT_SETTINGS), ...input };
  const allowed = new Set([
    "schemaVersion",
    "gameDirectory",
    "launchMode",
    "playsets",
    "activePlaysetId",
    "disabledDlcIds",
    "gameOptions",
    "modDisplayNames",
    "launcherPreferences",
  ]);
  if (Object.keys(input).some((key) => !allowed.has(key)))
    throw new Error("启动器设置包含不支持的字段。");
  if (
    typeof input.gameDirectory !== "string" ||
    input.gameDirectory.length > 4096 ||
    /[\0\r\n]/.test(input.gameDirectory)
  ) {
    throw new Error("游戏目录无效，请重新选择。");
  }
  if (input.gameDirectory && !path.isAbsolute(input.gameDirectory))
    throw new Error("请选择完整的游戏目录。");
  if (!["normal", "debug"].includes(input.launchMode))
    throw new Error("不支持的启动模式。");
  if (![1, 2].includes(input.schemaVersion))
    throw new Error("此配置来自更新版本，请使用对应的启动器。");
  if (
    !isObject(input.modDisplayNames) ||
    Object.keys(input.modDisplayNames).length > 10000
  )
    throw new Error("模组显示名称配置无效。");
  const modDisplayNames = Object.fromEntries(
    Object.entries(input.modDisplayNames).map(([id, value]) => {
      if (
        !id ||
        id.length > 4096 ||
        /[\0-\x1f]/.test(id) ||
        !isObject(value) ||
        Object.keys(value).some((key) => !["name", "kind"].includes(key)) ||
        typeof value.name !== "string" ||
        !value.name.trim() ||
        value.name.trim().length > 128 ||
        /[\0-\x1f]/.test(value.name) ||
        !["custom", "translated"].includes(value.kind)
      )
        throw new Error("模组显示名称须为 1 至 128 个字符。");
      return [id, { name: value.name.trim(), kind: value.kind }];
    }),
  );
  const normalizeDlc = (ids) => {
    if (ids === undefined || ids === null) return null;
    if (
      !Array.isArray(ids) ||
      ids.length > 2000 ||
      ids.some(
        (id) =>
          typeof id !== "string" ||
          !id ||
          id.length > 1024 ||
          /[\0\r\n]/.test(id),
      )
    ) {
      throw new Error("DLC 选择格式无效。");
    }
    return [...new Set(ids)];
  };
  if (
    !isObject(input.gameOptions) ||
    Object.keys(input.gameOptions).length > 100 ||
    Object.entries(input.gameOptions).some(
      ([key, value]) =>
        !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(key) ||
        !["string", "number", "boolean"].includes(typeof value) ||
        (typeof value === "string" &&
          (value.length > 200 || /[\0\r\n]/.test(value))) ||
        (typeof value === "number" && !Number.isFinite(value)),
    )
  ) {
    throw new Error("游戏设置格式无效。");
  }
  if (
    !isObject(input.launcherPreferences) ||
    Object.keys(input.launcherPreferences).some(
      (key) =>
        ![
          "closeOnLaunch",
          "language",
          "homeLayout",
          "trayWhileRunning",
          "restoreOnGameExit",
          "notifyCrash",
          "notifyUpdates",
          "notifyReady",
          "onboardingCompleted",
          "checkWorkshopBeforeLaunch",
          "autoAddSubscribed",
          "uiScale",
        ].includes(key),
    ) ||
    typeof input.launcherPreferences.closeOnLaunch !== "boolean"
  )
    throw new Error("启动器偏好格式无效。");
  // Contract 13.4: the two ways of leaving the launcher while the game runs are
  // mutually exclusive, and every desktop switch is a boolean.
  for (const key of [
    "trayWhileRunning",
    "restoreOnGameExit",
    "notifyCrash",
    "notifyUpdates",
    "notifyReady",
    "onboardingCompleted",
    "checkWorkshopBeforeLaunch",
    "autoAddSubscribed",
  ])
    if (
      Object.hasOwn(input.launcherPreferences, key) &&
      typeof input.launcherPreferences[key] !== "boolean"
    )
      throw new Error("启动器偏好格式无效。");
  if (
    input.launcherPreferences.trayWhileRunning === true &&
    input.launcherPreferences.closeOnLaunch === true
  )
    throw new Error("“游戏运行时缩到托盘”和“启动游戏后关闭启动器”只能选一个。");
  // Existing v1/v2 preferences have no launcher language. Keep their Chinese UI.
  const launcherLanguage = Object.hasOwn(input.launcherPreferences, "language")
    ? input.launcherPreferences.language
    : DEFAULT_SETTINGS.launcherPreferences.language;
  if (!LAUNCHER_LANGUAGES.has(launcherLanguage))
    throw new Error("启动器语言无效，请选择支持的语言。");
  if (
    Object.hasOwn(input.launcherPreferences, "homeLayout") &&
    !["full", "compact"].includes(input.launcherPreferences.homeLayout)
  )
    throw new Error("启动器偏好格式无效。");
  // Contract 14.3: interface scaling is one of four fixed steps.
  if (
    Object.hasOwn(input.launcherPreferences, "uiScale") &&
    ![90, 100, 110, 125].includes(input.launcherPreferences.uiScale)
  )
    throw new Error("界面缩放无效，请选择 90%、100%、110% 或 125%。");
  if (
    !Array.isArray(input.playsets) ||
    !input.playsets.length ||
    input.playsets.length > 100
  )
    throw new Error("请保留 1 至 100 个模组预设。");
  const ids = new Set();
  const playsets = input.playsets.map((playset) => {
    if (
      !isObject(playset) ||
      typeof playset.id !== "string" ||
      !playset.id ||
      playset.id.length > 120 ||
      ids.has(playset.id)
    ) {
      throw new Error("预设标识无效或重复。");
    }
    ids.add(playset.id);
    if (
      typeof playset.name !== "string" ||
      !playset.name.trim() ||
      playset.name.trim().length > 128
    )
      throw new Error("预设名称须为 1 至 128 个字符。");
    if (
      !Array.isArray(playset.modIds) ||
      playset.modIds.length > 10000 ||
      playset.modIds.some(
        (id) => typeof id !== "string" || !id || id.length > 4096,
      )
    ) {
      throw new Error("预设中的模组列表无效。");
    }
    const modOrder = playset.modOrder ?? playset.modIds;
    if (
      !Array.isArray(modOrder) ||
      modOrder.length > 10000 ||
      modOrder.some((id) => typeof id !== "string" || !id || id.length > 4096)
    )
      throw new Error("模组加载顺序无效。");
    const order = [...new Set([...modOrder, ...playset.modIds])];
    const enabled = new Set(playset.modIds);
    const references = playset.modReferences ?? [];
    if (
      !Array.isArray(references) ||
      references.length > 10000 ||
      references.some(
        (ref) =>
          !isObject(ref) ||
          typeof ref.id !== "string" ||
          !order.includes(ref.id) ||
          typeof ref.name !== "string" ||
          ref.name.length > 1024 ||
          !["local", "workshop", "pdx"].includes(ref.source) ||
          (ref.remoteId !== null && typeof ref.remoteId !== "string"),
      )
    )
      throw new Error("模组引用信息无效。");
    if (
      playset.origin !== undefined &&
      playset.origin !== null &&
      (typeof playset.origin !== "string" || playset.origin.length > 200)
    )
      throw new Error("预设来源信息无效。");
    const unmappedDlcIds = normalizeDlc(playset.unmappedDlcIds) ?? [];
    return {
      id: playset.id,
      name: playset.name.trim(),
      modIds: order.filter((id) => enabled.has(id)),
      modOrder: order,
      disabledDlcIds: normalizeDlc(playset.disabledDlcIds),
      modReferences: references.map(
        ({ id, name, source, remoteId, version }) => {
          if (
            version !== undefined &&
            (typeof version !== "string" ||
              version.length > 255 ||
              /[\0\r\n]/.test(version))
          )
            throw new Error("模组固定版本无效。");
          return {
            id,
            name,
            source,
            remoteId,
            ...(version === undefined ? {} : { version }),
          };
        },
      ),
      origin: playset.origin ?? null,
      unmappedDlcIds,
    };
  });
  if (
    typeof input.activePlaysetId !== "string" ||
    !ids.has(input.activePlaysetId)
  )
    throw new Error("当前模组预设不存在。");
  return {
    schemaVersion: 2,
    gameDirectory: input.gameDirectory.trim(),
    launchMode: input.launchMode,
    playsets,
    activePlaysetId: input.activePlaysetId,
    disabledDlcIds: normalizeDlc(input.disabledDlcIds),
    gameOptions: { ...input.gameOptions },
    modDisplayNames,
    launcherPreferences: {
      // Stored preferences keep exactly what the profile had: an older file has none of
      // the desktop switches, and readers fall back to the defaults below (13.4).
      ...input.launcherPreferences,
      language: launcherLanguage,
    },
  };
}

function normalizeSettings(input) {
  return instances.normalizeSettings(input, normalizeProfileSettings);
}

function createLauncherService(options = {}) {
  if (!options.settingsPath || !options.documentsPath)
    throw new Error("缺少启动器配置目录。");
  const settingsPath = path.resolve(options.settingsPath);
  // Launch records live next to the settings file: they describe what the user's
  // configuration actually did, not what it was meant to do (contract 6.1).
  const launchRecords = createLaunchRecords({
    storageDirectory: path.dirname(settingsPath),
  });
  let userData = path.join(
    options.documentsPath,
    "Paradox Interactive",
    "Hearts of Iron IV",
  );
  const spawnProcess = options.spawnProcess || spawn;
  const thumbnails = createModThumbnails();
  let settings;
  let settingsProblem;
  let steamRootsPromise;
  let queue = Promise.resolve();
  let launchStatus = {
    running: false,
    pid: null,
    startedAt: null,
    lastExitCode: null,
  };

  async function resolveUserData() {
    userData = await resolveSettingsUserData(settings);
    return userData;
  }

  async function resolveSettingsUserData(selected) {
    const instance = selected.gameInstances.find(
      (item) => item.id === selected.activeGameInstanceId,
    );
    if (instance.isolated)
      return instances.resolveUserData(settingsPath, instance.id);
    return gameSupport.resolveUserDirectory(
      selected.gameDirectory,
      options.documentsPath,
    );
  }

  async function readLaunchStatus() {
    if (launchStatus.running && !launchStatus.external)
      return { ...launchStatus };
    if (options.processProbe) {
      const external = await options.processProbe();
      return external
        ? {
            running: true,
            pid: external.pid,
            startedAt: null,
            lastExitCode: null,
            external: true,
          }
        : { ...launchStatus, running: false };
    }
    // Injected spawns belong to isolated tests; never inspect the real game there.
    if (!options.spawnProcess && process.platform === "win32") {
      try {
        const { stdout } = await execFileAsync(
          "tasklist.exe",
          ["/FI", "IMAGENAME eq hoi4.exe", "/FO", "CSV", "/NH"],
          { windowsHide: true, timeout: 3000 },
        );
        const match = stdout.match(/"hoi4\.exe","(\d+)"/i);
        if (match)
          return {
            running: true,
            pid: Number(match[1]),
            startedAt: null,
            lastExitCode: null,
            external: true,
          };
      } catch {
        /* A transient process query must not break configuration browsing. */
      }
    }
    return { ...launchStatus, running: false };
  }

  function serialized(fn) {
    const next = queue.then(fn, fn);
    queue = next.catch(() => {});
    return next;
  }

  async function steamRoots() {
    if (!steamRootsPromise)
      steamRootsPromise = (async () => {
        let roots = options.steamRoots
          ? [...options.steamRoots]
          : [
              process.env["ProgramFiles(x86)"] &&
                path.join(process.env["ProgramFiles(x86)"], "Steam"),
              process.env.ProgramFiles &&
                path.join(process.env.ProgramFiles, "Steam"),
              process.env.LOCALAPPDATA &&
                path.join(process.env.LOCALAPPDATA, "Steam"),
            ].filter(Boolean);
        if (!options.steamRoots && process.platform === "win32") {
          try {
            const { stdout } = await execFileAsync(
              "reg.exe",
              ["query", "HKCU\\Software\\Valve\\Steam", "/v", "SteamPath"],
              { windowsHide: true, timeout: 3000 },
            );
            const registryPath = stdout
              .match(/SteamPath\s+REG_SZ\s+(.+)/i)?.[1]
              ?.trim();
            if (registryPath) roots.unshift(registryPath);
          } catch {
            /* Steam is optional; manual directory selection remains available. */
          }
        }
        const expanded = [];
        const seen = new Set();
        for (let index = 0; index < roots.length; index++) {
          const root = path.resolve(roots[index]);
          if (seen.has(canonical(root))) continue;
          seen.add(canonical(root));
          expanded.push(root);
          const libraries = await readOptional(
            path.join(root, "steamapps", "libraryfolders.vdf"),
          ).catch(() => null);
          if (libraries) {
            for (const match of libraries.matchAll(
              /"path"\s*"((?:\\.|[^"\\])*)"/g,
            )) {
              roots.push(match[1].replace(/\\(["\\])/g, "$1"));
            }
            // Pre-2021 Steam library files use numeric keys with a string value.
            for (const match of libraries.matchAll(
              /"\d+"\s*"([A-Za-z]:[^"\r\n]+)"/g,
            ))
              roots.push(match[1].replace(/\\\\/g, "\\"));
          }
        }
        return expanded;
      })();
    return steamRootsPromise;
  }

  async function findGame() {
    for (const root of await steamRoots()) {
      const manifest = await readOptional(
        path.join(root, "steamapps", "appmanifest_394360.acf"),
      ).catch(() => null);
      const installDir = manifest?.match(
        /"installdir"\s*"((?:\\.|[^"\\])*)"/,
      )?.[1];
      const candidates = [
        installDir &&
          path.join(
            root,
            "steamapps",
            "common",
            installDir.replace(/\\\\/g, "\\"),
          ),
        path.join(root, "steamapps", "common", "Hearts of Iron IV"),
      ].filter(Boolean);
      for (const candidate of candidates) {
        if (
          await exists(path.join(candidate, "hoi4.exe"), "file").catch(
            () => false,
          )
        )
          return candidate;
      }
    }
    return "";
  }

  // Contract 15.2: other HOI4 installations for the first-run wizard. Reuses the
  // Steam library discovery above plus the current game's library, and excludes the
  // active directory and every existing version instance.
  async function otherGameInstalls() {
    await loadSettings();
    const roots = [...(await steamRoots())];
    if (settings.gameDirectory) {
      const index = forward(settings.gameDirectory)
        .toLowerCase()
        .lastIndexOf("/steamapps/common/");
      if (index >= 0) roots.push(settings.gameDirectory.slice(0, index));
    }
    return gameDiscovery.discoverOtherInstalls({
      roots: [...new Set(roots.map((item) => path.resolve(item)))],
      currentDirectory: settings.gameDirectory,
      instanceDirectories: settings.gameInstances.map(
        (item) => item.gameDirectory,
      ),
      readMetadata: (directory) => gameSupport.readGameMetadata(directory),
    });
  }

  async function loadSettings() {
    if (settings) return;
    const content = await readOptional(settingsPath);
    if (content !== null) {
      try {
        settings = normalizeSettings(
          JSON.parse(content.replace(/^\uFEFF/, "")),
        );
      } catch {
        settings = normalizeSettings(clone(DEFAULT_SETTINGS));
        settingsProblem =
          "启动器配置文件损坏，已保留原文件。请先备份并移走该文件，再重启启动器：" +
          settingsPath;
      }
    } else {
      // A brand-new profile: pick the launcher language from the operating system
      // instead of forcing Chinese. The host passes `app.getLocale()` (as a value or
      // a getter, so the service can stay lazy); without one the historical Chinese
      // default stays.
      const systemLanguage =
        typeof options.systemLanguage === "function"
          ? options.systemLanguage()
          : options.systemLanguage;
      settings = normalizeSettings({
        ...clone(DEFAULT_SETTINGS),
        launcherPreferences: {
          ...DEFAULT_SETTINGS.launcherPreferences,
          language: mapSystemLanguage(systemLanguage),
          // A profile created now has never seen the wizard (contract 15.1).
          onboardingCompleted: false,
        },
      });
      settings.gameDirectory = await findGame();
      settings = normalizeSettings(settings);
      if (settings.gameDirectory)
        await atomicWrite(settingsPath, JSON.stringify(settings, null, 2));
    }
  }

  function ensureWritable() {
    if (settingsProblem) throw new Error(settingsProblem);
  }

  async function save(patch) {
    await loadSettings();
    ensureWritable();
    if (!isObject(patch)) throw new Error("启动器设置格式无效。");
    if (
      ["gameInstances", "activeGameInstanceId"].some((key) =>
        Object.hasOwn(patch, key),
      )
    )
      throw new Error("请通过版本实例操作修改版本配置。");
    const next = normalizeSettings({ ...settings, ...patch });
    if (
      next.gameDirectory !== settings.gameDirectory &&
      (await readLaunchStatus()).running
    )
      throw new Error("请先退出游戏，再切换版本实例或游戏目录。");
    if (
      Object.hasOwn(patch, "gameDirectory") &&
      next.gameDirectory &&
      !(await exists(path.join(next.gameDirectory, "hoi4.exe"), "file"))
    ) {
      throw new Error(
        "所选目录中没有 hoi4.exe，请选择钢铁雄心 IV 的安装目录。",
      );
    }
    if (
      Object.hasOwn(patch, "gameOptions") &&
      Object.keys(next.gameOptions).length
    ) {
      if (!next.gameDirectory)
        throw new Error("请先配置游戏目录，再修改游戏设置。");
      const targetUserData = await resolveSettingsUserData(next);
      await gameSupport.planGameOptions(
        next.gameDirectory,
        targetUserData,
        next.gameOptions,
      );
    }
    await atomicWrite(settingsPath, JSON.stringify(next, null, 2));
    settings = next;
    return clone(settings);
  }

  async function changeInstance(action, input) {
    await loadSettings();
    ensureWritable();
    if ((await readLaunchStatus()).running)
      throw new Error("请先退出游戏，再切换版本实例或游戏目录。");
    const next = normalizeSettings(instances.change(settings, action, input));
    if (
      action === "create" &&
      !(await exists(path.join(next.gameDirectory, "hoi4.exe"), "file"))
    )
      throw new Error(
        "所选目录中没有 hoi4.exe，请选择钢铁雄心 IV 的安装目录。",
      );
    // Resolve before committing, so an unsafe managed directory cannot become active.
    await resolveSettingsUserData(next);
    const previousSettings = settings;
    const previousUserData = userData;
    try {
      settings = next;
      // Validate the complete candidate scan before committing the selection.
      // Broken metadata in an old installation must not trap the UI on it.
      const result = await state();
      await atomicWrite(settingsPath, JSON.stringify(next, null, 2));
      return result;
    } catch (error) {
      settings = previousSettings;
      userData = previousUserData;
      await thumbnails.replace([]);
      throw error;
    }
  }

  // Mod repository folders (docs/mod-repository.md 6.1) whose deleted projects the
  // trash may put back; the user directory itself is always allowed.
  async function trashRoots() {
    try {
      const roots = await options.getTrashRoots?.();
      return Array.isArray(roots) ? roots : [];
    } catch {
      return [];
    }
  }

  // A Workshop-layout folder (Steam's or the download library's) as a library entry.
  async function workshopFolderMod(itemId, contentPath, existing) {
    const descriptorPath = path.join(contentPath, "descriptor.mod");
    const text = await readOptional(descriptorPath);
    if (text === null) return null;
    const document = parseDocument(text.replace(/^\uFEFF/, ""));
    const list = (key) =>
      Array.isArray(document.get(key))
        ? document.get(key).filter((value) => !["{", "}", "="].includes(value))
        : [];
    const field = (key) =>
      typeof document.get(key) === "string" ? document.get(key) : "";
    return {
      id: "workshop:" + itemId,
      name: field("name") || "Workshop " + itemId,
      source: "workshop",
      descriptorPath,
      contentPath,
      supportedVersion: field("supported_version"),
      tags: list("tags"),
      replacePaths: Array.isArray(document.get("replace_path"))
        ? document.get("replace_path")
        : [],
      dependencies: list("dependencies"),
      remoteId: itemId,
      version: field("version"),
      picture: field("picture"),
      available: true,
      workshopId: itemId,
      descriptorText: text,
      managedDescriptorPath: existing?.managedDescriptorPath,
    };
  }

  async function scanMods(warnings, { includeProjects = true } = {}) {
    const found = new Map();
    const references =
      settings.playsets.find((item) => item.id === settings.activePlaysetId)
        ?.modReferences || [];
    const modDirectory = path.join(userData, "mod");
    let descriptors = [];
    try {
      descriptors = await fs.readdir(modDirectory, { withFileTypes: true });
    } catch (error) {
      if (error.code !== "ENOENT")
        warnings.push("无法读取本地模组目录，请检查文件访问权限。");
    }
    const pinnedVersions = new Map(
      references.map((ref) => [ref.id, ref.version]),
    );
    const scanned = await mapLimit(
      descriptors
        .filter(
          (item) => item.isFile() && item.name.toLowerCase().endsWith(".mod"),
        )
        .sort((a, b) => a.name.localeCompare(b.name)),
      MOD_SCAN_CONCURRENCY,
      async (entry) => {
        const descriptorPath = path.join(modDirectory, entry.name);
        try {
          const content = await fs.readFile(descriptorPath, "utf8");
          // Fixed project registrations are generated only as launch outputs;
          // their library identity is the parent project, not another mod.
          if (content.startsWith("# Managed by IRONCLAD project version.\n"))
            return null;
          const document = parseDocument(content.replace(/^\uFEFF/, ""));
          const rawPath = document.get("path") || document.get("archive");
          const contentPath =
            typeof rawPath === "string" && rawPath
              ? path.resolve(userData, rawPath)
              : "";
          const remote = document.get("remote_file_id");
          const pdxMatch = entry.name.match(/^pdx_(\d+)(?:_(\d+))?\.mod$/i);
          const pdxId = pdxMatch?.[1] || null;
          const workshopId =
            (typeof remote === "string" && /^\d+$/.test(remote)
              ? remote
              : null) ||
            forward(contentPath).match(
              /\/workshop\/content\/394360\/(\d+)(?:\/|$)/,
            )?.[1] ||
            entry.name.match(/(?:^ugc_|^ironclad_ugc_)(\d+)\.mod$/i)?.[1];
          const id = pdxId
            ? "pdx:" + pdxId
            : workshopId
              ? "workshop:" + workshopId
              : "local:" + entry.name.toLowerCase();
          const managedDescriptor =
            !pdxId &&
            !!workshopId &&
            content.replace(/^\uFEFF/, "").startsWith(MANAGED_MARKER);
          const liveDescriptorPath =
            managedDescriptor && contentPath
              ? path.join(contentPath, "descriptor.mod")
              : "";
          const liveDescriptorText = liveDescriptorPath
            ? await readOptional(liveDescriptorPath)
            : null;
          const metadata =
            managedDescriptor && liveDescriptorText !== null
              ? parseDocument(liveDescriptorText.replace(/^\uFEFF/, ""))
              : document;
          const available =
            !!contentPath &&
            (await exists(contentPath)) &&
            (!managedDescriptor || liveDescriptorText !== null);
          const mod = {
            id,
            name:
              typeof metadata.get("name") === "string"
                ? metadata.get("name")
                : entry.name.slice(0, -4),
            source: pdxId ? "pdx" : workshopId ? "workshop" : "local",
            managedPdx: Boolean(
              pdxId &&
                /^# Managed by IRONCLAD PDX installer: [a-f0-9-]{36}\r?\n/.test(
                  content,
                ),
            ),
            descriptorPath: managedDescriptor
              ? liveDescriptorPath
              : descriptorPath,
            contentPath,
            supportedVersion:
              typeof metadata.get("supported_version") === "string"
                ? metadata.get("supported_version")
                : "",
            tags: Array.isArray(metadata.get("tags"))
              ? metadata
                  .get("tags")
                  .filter((tag) => !["{", "}", "="].includes(tag))
              : [],
            // Category rules read replace_path (contract 6.3).
            replacePaths: Array.isArray(metadata.get("replace_path"))
              ? metadata.get("replace_path")
              : [],
            dependencies: Array.isArray(metadata.get("dependencies"))
              ? metadata
                  .get("dependencies")
                  .filter((value) => !["{", "}", "="].includes(value))
              : [],
            remoteId: pdxId || workshopId || null,
            installedRevision: pdxMatch?.[2] || null,
            version:
              typeof metadata.get("version") === "string"
                ? metadata.get("version")
                : "",
            picture:
              typeof metadata.get("picture") === "string"
                ? metadata.get("picture")
                : "",
            available,
            localDescriptor: managedDescriptor ? undefined : descriptorPath,
            workshopId,
            managedDescriptorPath: managedDescriptor
              ? descriptorPath
              : undefined,
            descriptorText: managedDescriptor ? liveDescriptorText : undefined,
          };
          return { id, mod, pdxId, managedDescriptor, available };
        } catch {
          return { warning: "无法读取模组描述文件：" + entry.name };
        }
      },
    );
    // Merge in descriptor order so duplicate identifiers resolve as before.
    for (const candidate of scanned) {
      if (!candidate) continue;
      if (candidate.warning) {
        warnings.push(candidate.warning);
        continue;
      }
      const { id, mod, pdxId, managedDescriptor, available } = candidate;
      const previous = found.get(id);
      const pinned = pinnedVersions.get(id);
      const pdxPriority = (value) =>
        pinned
          ? Number(value.installedRevision === pinned)
          : value.managedPdx
            ? 2
            : Number(!value.installedRevision);
      if (
        !previous ||
        (!previous.available && available) ||
        (pdxId && available && pdxPriority(mod) > pdxPriority(previous)) ||
        (previous.managedDescriptorPath && !managedDescriptor && available)
      )
        found.set(id, mod);
    }
    const roots = [...(await steamRoots())];
    if (settings.gameDirectory) {
      const steamappsIndex = forward(settings.gameDirectory)
        .toLowerCase()
        .lastIndexOf("/steamapps/common/");
      if (steamappsIndex >= 0)
        roots.push(settings.gameDirectory.slice(0, steamappsIndex));
    }
    for (const root of [...new Set(roots.map((item) => path.resolve(item)))]) {
      const workshopDirectory = path.join(
        root,
        "steamapps",
        "workshop",
        "content",
        "394360",
      );
      let items = [];
      try {
        items = await fs.readdir(workshopDirectory, { withFileTypes: true });
      } catch (error) {
        if (error.code !== "ENOENT")
          warnings.push("无法读取 Steam 创意工坊目录。");
      }
      const scanned = await mapLimit(
        items.filter(
          (entry) => entry.isDirectory() && /^\d+$/.test(entry.name),
        ),
        MOD_SCAN_CONCURRENCY,
        async (item) => {
          const id = "workshop:" + item.name;
          const existing = found.get(id);
          if (existing?.available && !existing.managedDescriptorPath)
            return null;
          const contentPath = path.join(workshopDirectory, item.name);
          try {
            const mod = await workshopFolderMod(item.name, contentPath, existing);
            return mod ? { id, mod } : null;
          } catch {
            return { warning: "无法读取创意工坊模组：" + item.name };
          }
        },
      );
      // Apply in directory order; identifier collisions keep the later descriptor.
      for (const candidate of scanned) {
        if (!candidate) continue;
        if (candidate.warning) {
          warnings.push(candidate.warning);
          continue;
        }
        found.set(candidate.id, candidate.mod);
      }
    }
    // The launcher's own download library (docs/mod-repository.md 5.3) has the same
    // layout as a Workshop folder. Its copy wins over Steam's: the user fetched it in
    // the launcher on purpose. A descriptor the user wrote for some other folder
    // keeps its place, as it does against Steam's folder.
    const library = options.getDownloadLibrary
      ? await Promise.resolve()
          .then(() => options.getDownloadLibrary())
          .catch(() => null)
      : null;
    if (library?.contentRoot) {
      let items = [];
      try {
        items = await fs.readdir(library.contentRoot, { withFileTypes: true });
      } catch (error) {
        if (error.code !== "ENOENT") warnings.push("无法读取下载库目录。");
      }
      const scanned = await mapLimit(
        items.filter(
          (entry) => entry.isDirectory() && /^\d+$/.test(entry.name),
        ),
        MOD_SCAN_CONCURRENCY,
        async (item) => {
          const id = "workshop:" + item.name;
          const existing = found.get(id);
          const steamCopy =
            !!existing &&
            /\/workshop\/content\/394360\/\d+$/i.test(
              forward(path.resolve(existing.contentPath || "")),
            );
          if (
            existing?.available &&
            existing.localDescriptor &&
            !existing.managedDescriptorPath &&
            !steamCopy
          )
            return null;
          try {
            const mod = await workshopFolderMod(
              item.name,
              path.join(library.contentRoot, item.name),
              existing,
            );
            return mod
              ? { id, mod: { ...mod, origin: "library", steamCopy: steamCopy && !!existing.available } }
              : null;
          } catch {
            return { warning: "无法读取下载库里的模组：" + item.name };
          }
        },
      );
      for (const candidate of scanned) {
        if (!candidate) continue;
        if (candidate.warning) {
          warnings.push(candidate.warning);
          continue;
        }
        found.set(candidate.id, candidate.mod);
      }
    }
    if (includeProjects && options.getModProjects) {
      const projects = await options.getModProjects();
      for (const project of projects) {
        if (canonical(project.userData) !== canonical(userData)) continue;
        const existing = [...found.values()].find(
          (mod) =>
            canonical(mod.localDescriptor || mod.descriptorPath) ===
            canonical(project.descriptorPath),
        );
        if (!existing) continue;
        found.delete(existing.id);
        const mod = {
          ...existing,
          id: project.modId,
          name: project.name,
          source: "local",
          remoteId: null,
          workshopId: undefined,
          projectId: project.id,
          projectSourceId:
            project.originModId ||
            project.originRef?.modId ||
            project.upstreamRef?.modId ||
            null,
          projectSnapshots: project.snapshots,
          projectVersion: null,
          available:
            existing.available &&
            canonical(existing.contentPath) === canonical(project.workPath),
        };
        const version = references.find(
          (ref) => ref.id === project.modId,
        )?.version;
        if (options.resolveProjectVersion) {
          try {
            const snapshot = await options.resolveProjectVersion(
              project.id,
              version || null,
            );
            mod.contentPath = snapshot.contentPath;
            mod.projectVersion = snapshot.snapshotId;
            mod.projectDescriptorText = snapshot.descriptorText;
            mod.projectVersionName = snapshot.name;
            const metadata = parseDocument(
              snapshot.descriptorText.replace(/^\uFEFF/, ""),
            );
            mod.supportedVersion = metadata.get("supported_version") || "";
            mod.dependencies = Array.isArray(metadata.get("dependencies"))
              ? metadata.get("dependencies")
              : [];
            mod.version = metadata.get("version") || "";
            mod.available = true;
          } catch (error) {
            mod.available = false;
            mod.projectError = error.message;
          }
        } else if (version) {
          mod.available = false;
          mod.projectError = "无法核实项目固定版本。";
        }
        found.set(mod.id, mod);
      }
    }
    return [...found.values()].sort((a, b) =>
      a.name.localeCompare(b.name, "zh-CN"),
    );
  }

  async function state({ includeProjects = true } = {}) {
    await loadSettings();
    const warnings = settingsProblem ? [settingsProblem] : [];
    const executable = settings.gameDirectory
      ? path.join(settings.gameDirectory, "hoi4.exe")
      : "";
    const found =
      !!executable && (await exists(executable, "file").catch(() => false));
    if (settings.gameDirectory && !found)
      warnings.push("游戏目录中的 hoi4.exe 不存在，请重新选择安装目录。");
    let launchBlockedReason = settingsProblem || "";
    let userDirectoryResolved = true;
    try {
      await resolveUserData();
    } catch (error) {
      userDirectoryResolved = false;
      // Never scan the previous instance if the new directory cannot be resolved.
      userData =
        settings.activeGameInstanceId === "default"
          ? path.join(
              options.documentsPath,
              "Paradox Interactive",
              "Hearts of Iron IV",
            )
          : path.join(
              path.dirname(settingsPath),
              "game-instances",
              settings.activeGameInstanceId,
              "user-data",
            );
      launchBlockedReason = error.message;
      warnings.push(error.message);
    }
    // These reads are independent; overlap them instead of adding up their waits.
    // Each result is wrapped so a failure in one read never surfaces as an
    // unhandled rejection while another read fails first.
    const settle = (promise) =>
      promise.then(
        (value) => ({ value }),
        (error) => ({ error }),
      );
    const metadataPromise = settle(
      found
        ? gameSupport.readGameMetadata(settings.gameDirectory)
        : Promise.resolve({ version: null, displayVersion: null }),
    );
    const dlcPromise = settle(
      userDirectoryResolved
        ? gameSupport.readDlc(settings.gameDirectory, userData)
        : Promise.resolve({ items: [], disabledIds: [], warnings: [] }),
    );
    const gameOptionsPromise = settle(
      userDirectoryResolved
        ? gameSupport.readGameOptions(settings.gameDirectory, userData)
        : Promise.resolve({ layout: [], values: {}, warnings: [] }),
    );
    const launchStatusPromise = settle(readLaunchStatus());
    const [metadataResult, rawMods] = await Promise.all([
      metadataPromise,
      userDirectoryResolved
        ? scanMods(warnings, { includeProjects })
        : Promise.resolve([]),
    ]);
    if (metadataResult.error) throw metadataResult.error;
    const metadata = metadataResult.value;
    const version = metadata.version;
    const mods = rawMods.map(
      ({
        localDescriptor,
        workshopId,
        descriptorText,
        managedDescriptorPath,
        projectDescriptorText,
        ...mod
      }) => mod,
    );
    const picturesPromise = includeProjects
      ? thumbnails.replace(mods)
      : Promise.resolve(null);
    const activePlayset = settings.playsets.find(
      (item) => item.id === settings.activePlaysetId,
    );
    if (activePlayset.unmappedDlcIds.length) {
      launchBlockedReason = `当前预设有 ${activePlayset.unmappedDlcIds.length} 个 DLC 无法匹配，请在 DLC 页面处理后启动。`;
      warnings.push(launchBlockedReason);
    }
    const mismatchedPins = activePlayset.modReferences.filter(
      (ref) =>
        ref.source === "pdx" &&
        ref.version &&
        activePlayset.modIds.includes(ref.id) &&
        mods.some(
          (mod) =>
            mod.id === ref.id &&
            mod.available &&
            mod.installedRevision !== ref.version,
        ),
    );
    if (mismatchedPins.length) {
      launchBlockedReason =
        "当前预设要求的 Paradox 模组版本未安装或无法核实：" +
        mismatchedPins.map((ref) => `${ref.name} (${ref.version})`).join("、");
      warnings.push(launchBlockedReason);
    }
    const selected = activePlayset.modIds;
    const duplicateProject = mods.find(
      (mod) =>
        selected.includes(mod.id) &&
        mod.projectSourceId &&
        selected.includes(mod.projectSourceId),
    );
    if (duplicateProject) {
      launchBlockedReason =
        "完整二改项目与其原版不能同时启用，请在播放集中选择其中一个。";
      warnings.push(launchBlockedReason);
    }
    const available = new Set(
      mods.filter((mod) => mod.available).map((mod) => mod.id),
    );
    const missing = selected.filter((id) => !available.has(id));
    if (missing.length)
      warnings.push(
        "当前预设有 " +
          missing.length +
          " 个模组不可用，请移除或重新安装后启动。",
      );
    for (const mod of mods) {
      const localRoot = canonical(path.join(userData, "mod")) + path.sep;
      mod.canEdit = Boolean(
        !mod.projectId &&
          mod.source !== "pdx" &&
          mod.available &&
          canonical(mod.contentPath).startsWith(localRoot) &&
          canonical(path.dirname(mod.descriptorPath)) ===
            canonical(path.join(userData, "mod")),
      );
      const supportedParts = mod.supportedVersion?.split(".");
      const installedParts = version?.split(".");
      mod.compatibility =
        !supportedParts?.length || !installedParts?.length
          ? "unknown"
          : supportedParts.every(
                (part, index) =>
                  part === "*" ||
                  part.toLowerCase() === "x" ||
                  part === installedParts[index],
              )
            ? "compatible"
            : "different";
      // Descriptor dependencies also express load order and optional compatibility.
      // Names alone cannot establish required items. Keep this legacy field empty
      // until prerequisites can be verified from a separate authoritative source.
      mod.missingDependencies = [];
    }
    // Category (contract 6.3): rules read tags, replace_path and one readdir of the
    // mod root. Archive mods only expose tags, so they are judged by tags alone.
    const { classifyMod } = await import("../src/mod-category.mjs");
    for (const mod of mods) {
      let rootEntries = null;
      if (mod.contentPath) {
        try {
          rootEntries = (
            await fs.readdir(mod.contentPath, { withFileTypes: true })
          ).map((entry) => entry.name.toLowerCase());
        } catch {
          rootEntries = null;
        }
      }
      mod.category = classifyMod({
        tags: mod.tags || [],
        replacePaths: mod.replacePaths || [],
        rootEntries,
        archived: Boolean(mod.archive),
      });
    }
    // Keep descriptor metadata unchanged; aliases only affect presentation.
    for (const mod of mods) {
      mod.originalName = mod.name;
      const display = settings.modDisplayNames[mod.id];
      mod.displayNameKind = display?.kind || null;
      if (display) mod.name = display.name;
    }
    // Delete capability is a display flag only; validate in bounded parallel work.
    const deleteFlagsPromise = userDirectoryResolved
      ? mapLimit(mods, DELETE_CHECK_CONCURRENCY, (mod) =>
          modRemoval.canRemoveLocalMod({ userData, mod, mods }),
        )
      : Promise.resolve(mods.map(() => false));
    const [pictures, deleteFlags, dlcResult, gameOptionsResult] =
      await Promise.all([
        picturesPromise,
        deleteFlagsPromise,
        dlcPromise,
        gameOptionsPromise,
      ]);
    if (dlcResult.error) throw dlcResult.error;
    if (gameOptionsResult.error) throw gameOptionsResult.error;
    const dlc = dlcResult.value;
    const gameOptions = gameOptionsResult.value;
    if (pictures)
      for (const mod of mods) mod.picture = pictures.get(mod.id) || mod.picture;
    for (let index = 0; index < mods.length; index++) {
      const mod = mods[index];
      mod.canDeleteLocal = Boolean(deleteFlags[index]);
      mod.canDelete =
        !mod.projectId &&
        (mod.source === "workshop" ||
          (mod.source === "pdx" && mod.managedPdx) ||
          mod.canDeleteLocal);
    }
    const disabledIds =
      activePlayset.disabledDlcIds ??
      settings.disabledDlcIds ??
      dlc.disabledIds;
    const disabled = new Set(disabledIds.map(dlcKey));
    dlc.items = dlc.items.map((item) => ({
      ...item,
      enabled: item.installed && !disabled.has(dlcKey(item.id)),
    }));
    dlc.disabledIds = disabledIds;
    warnings.push(...dlc.warnings);
    warnings.push(...gameOptions.warnings);
    gameOptions.persistedValues = { ...gameOptions.values };
    gameOptions.values = { ...gameOptions.values, ...settings.gameOptions };
    gameOptions.pending = { ...settings.gameOptions };
    const continueGame = userDirectoryResolved
      ? await gameSupport.readContinueGame(userData)
      : { available: false, reason: launchBlockedReason };
    const launchStatus = await launchStatusPromise;
    if (launchStatus.error) throw launchStatus.error;
    return {
      settings: clone(settings),
      game: {
        found,
        directory: settings.gameDirectory,
        executable,
        version,
        displayVersion: metadata.displayVersion,
      },
      mods,
      dlc,
      gameOptions,
      continueGame,
      launchStatus: launchStatus.value,
      launchBlockedReason,
      paths: {
        userData,
        settings: settingsPath,
        localMods: path.join(userData, "mod"),
        gameLogs: path.join(userData, "logs"),
        workshopContent: await resolveWorkshopContent(),
      },
      warnings,
    };
  }

  // First Steam library that actually contains HOI4 Workshop content (contract 3.3).
  // Nothing is created here: a missing library is reported as null.
  async function resolveWorkshopContent() {
    const roots = [...(await steamRoots())];
    if (settings.gameDirectory) {
      const index = settings.gameDirectory
        .replace(/\\/g, "/")
        .toLowerCase()
        .lastIndexOf("/steamapps/common/");
      if (index >= 0) roots.push(settings.gameDirectory.slice(0, index));
    }
    for (const root of [...new Set(roots.map((item) => path.resolve(item)))]) {
      const directory = path.join(
        root,
        "steamapps",
        "workshop",
        "content",
        "394360",
      );
      try {
        if ((await fs.stat(directory)).isDirectory()) return directory;
      } catch {
        /* try the next library */
      }
    }
    return null;
  }

  // Content stamp (contract 6.1): a stat-only fingerprint. Workshop mods would use the
  // Steam install timestamp when Steam is connected, but the launcher only learns that
  // from the worker, so every source uses the filesystem rule here.
  async function contentStamp(mod) {
    try {
      const info = await fs.stat(mod.contentPath);
      let size = 0;
      let descriptorTime = 0;
      if (mod.descriptorPath) {
        const stat = await fs.stat(mod.descriptorPath).catch(() => null);
        size = stat?.size ?? 0;
        descriptorTime = Math.trunc(stat?.mtimeMs ?? 0);
      }
      return {
        stamp: `fs:${Math.trunc(info.mtimeMs)}:${size}:${descriptorTime}`,
        updatedAt: Math.trunc(info.mtimeMs),
      };
    } catch {
      return { stamp: null, updatedAt: null };
    }
  }

  // Which DLC the game will see (contract 6.1): installed, and not disabled by this
  // playset. The playset's own disabledDlcIds win; without them the game enables all.
  async function enabledDlcIds(playset) {
    try {
      const read = await gameSupport.readDlc(settings.gameDirectory, userData);
      return read.items
        .filter(
          (item) =>
            item.installed && !(playset.disabledDlcIds || []).includes(item.id),
        )
        .map((item) => item.id);
    } catch {
      return [];
    }
  }

  async function launchRecordFor({
    metadata,
    playset,
    mods,
    result,
    campaignId,
    note,
    triage,
  }) {
    const byId = new Map(mods.map((mod) => [mod.id, mod]));
    const order = playset.modOrder.length ? playset.modOrder : playset.modIds;
    const members = [];
    for (const id of order) {
      const mod = byId.get(id);
      if (!mod) continue;
      const { stamp, updatedAt } = await contentStamp(mod);
      members.push({
        id: mod.id,
        name: mod.name,
        source: mod.source,
        remoteId: mod.remoteId ?? null,
        projectId: mod.projectId ?? null,
        enabled: playset.modIds.includes(id),
        stamp,
        updatedAt,
      });
    }
    return {
      // A launch started from a campaign is what the campaign log shows; a plain
      // launch is attributed later if exactly one save changed (contract 7.5).
      purpose: triage ? "triage" : campaignId ? "campaign" : "play",
      triageId: triage?.triageId || null,
      triageRound: triage?.round || null,
      campaignId: campaignId || null,
      note: note || null,
      instanceId: settings.activeGameInstanceId,
      instanceName:
        settings.gameInstances.find(
          (item) => item.id === settings.activeGameInstanceId,
        )?.name || "",
      gameVersion: metadata.version || "",
      playsetId: playset.id,
      playsetName: playset.name,
      members,
      disabledDlcIds: playset.disabledDlcIds ?? null,
      dlcIds: await enabledDlcIds(playset),
      gameOptions: settings.gameOptions,
      launchMode: settings.launchMode,
      startedAt: result.launchedAt,
      performanceSessionId: result.performanceSessionId ?? null,
    };
  }

  async function launch(request = {}) {
    await loadSettings();
    ensureWritable();
    if (
      !isObject(request) ||
      Object.keys(request).some(
        (key) =>
          ![
            "resume",
            "saveFilename",
            "campaignId",
            "note",
            // Triage launches are internal to the main process (contract 10.5).
            "triage",
            "triageId",
            "triageRound",
            "playsetOverride",
          ].includes(key),
      ) ||
      (request.resume !== undefined && typeof request.resume !== "boolean") ||
      (request.saveFilename !== undefined &&
        (!request.resume || typeof request.saveFilename !== "string")) ||
      (request.campaignId !== undefined &&
        (typeof request.campaignId !== "string" ||
          !/^[a-f0-9-]{36}$/i.test(request.campaignId))) ||
      (request.note !== undefined &&
        (typeof request.note !== "string" || request.note.length > 200)) ||
      (request.triage !== undefined && typeof request.triage !== "boolean") ||
      (request.triageRound !== undefined &&
        (!Number.isInteger(request.triageRound) || request.triageRound < 1)) ||
      (request.playsetOverride !== undefined && !isObject(request.playsetOverride))
    )
      throw new Error("启动请求无效。");
    if ((await readLaunchStatus()).running)
      throw new Error("游戏仍在运行，请退出后再开始新的战役。");
    const executable = path.join(settings.gameDirectory, "hoi4.exe");
    if (!settings.gameDirectory || !(await exists(executable, "file")))
      throw new Error("尚未找到游戏，请先选择包含 hoi4.exe 的安装目录。");
    await resolveUserData();
    const metadata = await gameSupport.readGameMetadata(settings.gameDirectory);
    const args = [
      ...(settings.launchMode === "debug"
        ? metadata.debugArgs
        : metadata.normalArgs),
    ];
    if (
      settings.gameInstances.find(
        (item) => item.id === settings.activeGameInstanceId,
      ).isolated
    ) {
      if (args.some((arg) => /^-{1,2}userdir(?:=|$)/i.test(arg)))
        throw new Error(
          "此游戏的启动参数已指定用户目录，无法安全启用版本隔离。",
        );
      args.push("-userdir=" + forward(userData));
    }
    if (request.resume) args.push("--continuelastsave");
    if (request.saveFilename !== undefined) {
      const filename = require("./campaigns.cjs").campaignSaveName(
        request.saveFilename,
      );
      const target = path.resolve(userData, "save games", filename);
      const safe = require("./managed-data.cjs");
      if (!safe.inside(path.join(userData, "save games"), target))
        throw new Error("存档路径超出当前版本目录。");
      await safe.file(target, 4 * 1024 ** 3);
      await safe.read(
        path.join(userData, "continue_game.json"),
        64 * 1024,
        true,
      );
    } else if (request.resume) {
      const continuation = await gameSupport.readContinueGame(userData);
      if (!continuation.available)
        throw new Error(continuation.reason || "没有可继续的存档。");
    }
    const optionPlan = Object.keys(settings.gameOptions).length
      ? await gameSupport.planGameOptions(
          settings.gameDirectory,
          userData,
          settings.gameOptions,
        )
      : { writes: [] };
    const mods = await scanMods([]);
    const available = new Map(mods.map((mod) => [mod.id, mod]));
    // A triage test launch runs on the round's enabled list instead of the playset
    // (contract 10.5). The override only reaches this function from the main process.
    const override = isObject(request.playsetOverride)
      ? request.playsetOverride
      : null;
    const active = settings.playsets.find(
      (item) => item.id === settings.activePlaysetId,
    );
    const playset = override
      ? {
          ...active,
          id: override.playsetId || active.id,
          name: override.playsetName || active.name,
          modIds: override.modIds || [],
          modOrder: override.modIds || [],
          disabledDlcIds:
            override.disabledDlcIds === undefined
              ? active.disabledDlcIds
              : override.disabledDlcIds,
          unmappedDlcIds: [],
        }
      : active;
    if (playset.unmappedDlcIds.length)
      throw new Error(
        "当前预设含无法匹配的 DLC，请先在 DLC 页面处理这些引用。",
      );
    const selected = playset.modIds.map((id) => available.get(id));
    if (selected.some((mod) => !mod?.available))
      throw new Error(
        "当前预设中有模组已移动或未安装，请刷新并移除不可用模组后重试。",
      );
    if (
      selected.some(
        (mod) =>
          mod.projectSourceId && playset.modIds.includes(mod.projectSourceId),
      )
    )
      throw new Error(
        "完整二改项目与其原版不能同时启用，请在播放集中选择其中一个。",
      );
    for (const ref of playset.modReferences) {
      if (
        ref.source === "pdx" &&
        ref.version &&
        playset.modIds.includes(ref.id) &&
        available.get(ref.id)?.installedRevision !== ref.version
      )
        throw new Error(
          `模组「${ref.name}」要求的 Paradox 版本 ${ref.version} 未安装或无法核实，请先安装该版本。`,
        );
    }
    const loadPath = path.join(userData, "dlc_load.json");
    // Reading the existing load file happens before anything is written, so a
    // failure here must not claim a restore that never happened. The raw errno
    // ("EISDIR: illegal operation on a directory, read") also reaches the user
    // verbatim — the i18n layer only translates strings it knows.
    let previous;
    try {
      previous = await readOptional(loadPath);
    } catch (error) {
      // One complete sentence per case, not "sentence + hint": the renderer
      // translates a whole known string, so a composed message would stay Chinese
      // in every other language.
      throw new Error(
        ["EACCES", "EPERM", "EISDIR", "ENOTDIR"].includes(error.code)
          ? "无法读取游戏文档目录中的 dlc_load.json，未启动游戏，也未改动任何文件。请先修复或恢复该文件（同名 .ironclad-backup-* 备份可改名还原），再重新启动。"
          : "无法读取游戏文档目录中的 dlc_load.json，未启动游戏，也未改动任何文件。请确认该文件存在且可读，必要时用同名 .ironclad-backup-* 备份还原。",
      );
    }
    let load = { disabled_dlcs: [], enabled_mods: [] };
    if (previous !== null) {
      try {
        load = JSON.parse(previous.replace(/^\uFEFF/, ""));
        if (!isObject(load)) throw new Error();
      } catch {
        throw new Error(
          "dlc_load.json 格式无效。为保护现有设置，未做修改；请先修复或备份该文件。",
        );
      }
    }
    // Capture effective launch settings before writes. Statistics metadata must
    // never delay launch with a full content hash or make a valid launch fail.
    let performanceEnvironment = null;
    try {
      const dlc = await gameSupport.readDlc(settings.gameDirectory, userData);
      const disabled = new Set(
        (
          playset.disabledDlcIds ??
          settings.disabledDlcIds ??
          dlc.disabledIds
        ).map(dlcKey),
      );
      const optionValues =
        optionPlan.values ??
        (await gameSupport.readGameOptions(settings.gameDirectory, userData))
          .values;
      performanceEnvironment = captureEnvironment({
        settings: clone(settings),
        game: {
          version: metadata.version || null,
          directory: settings.gameDirectory,
        },
        paths: { userData },
        mods,
        dlc: {
          ...dlc,
          items: dlc.items.map((item) => ({
            ...item,
            enabled: item.installed && !disabled.has(dlcKey(item.id)),
          })),
        },
        gameOptions: { values: optionValues },
      });
    } catch {
      // The detail view marks absent context as unknown; the collector can still run.
    }
    const changedFiles = [];
    // Every launch that changes a file leaves a timestamped backup next to it and
    // nothing ever removed them: measured in round 33, four launches produced four
    // extra files in the game's documents directory, and this machine had already
    // accumulated 13 from normal use. Keep the newest few per target — they exist so
    // a user can restore a value by hand, which the last handful covers — and drop
    // the rest so the directory does not grow without bound.
    const BACKUPS_PER_FILE = 5;
    async function pruneBackups(target) {
      try {
        const directory = path.dirname(target);
        const prefix = path.basename(target) + ".ironclad-backup-";
        const entries = (await fs.readdir(directory)).filter((name) =>
          name.startsWith(prefix),
        );
        if (entries.length <= BACKUPS_PER_FILE) return;
        // The stamp format is sortable (ISO with ':' and '.' replaced by '-'), so a
        // lexical sort is chronological.
        entries.sort();
        for (const name of entries.slice(0, entries.length - BACKUPS_PER_FILE))
          await fs.unlink(path.join(directory, name)).catch(() => {});
      } catch {
        // Pruning is housekeeping: it must never fail a launch.
      }
    }
    async function writeWithBackup(target, content) {
      const original = await readOptional(target);
      if (original === content) return;
      if (original !== null) {
        const backup =
          target +
          ".ironclad-backup-" +
          new Date().toISOString().replace(/[:.]/g, "-") +
          "-" +
          randomUUID().slice(0, 8);
        await fs.writeFile(backup, original, { flag: "wx" });
        await pruneBackups(target);
      }
      await atomicWrite(target, content);
      changedFiles.push({ target, previous: original });
    }
    try {
      if (request.saveFilename !== undefined) {
        await writeWithBackup(
          path.join(userData, "continue_game.json"),
          JSON.stringify(
            {
              filename: request.saveFilename,
              title: path.basename(request.saveFilename, ".hoi4"),
              is_remote: false,
            },
            null,
            2,
          ) + "\n",
        );
      }
      const enabledMods = [];
      for (const mod of selected) {
        let descriptor = mod.localDescriptor;
        if (mod.projectId && mod.projectDescriptorText !== undefined) {
          descriptor = path.join(
            userData,
            "mod",
            "ironclad_project_" + mod.projectId + "_pin.mod",
          );
          const original = await readOptional(descriptor);
          const marker = "# Managed by IRONCLAD project version.\n";
          if (original !== null && !original.startsWith(marker))
            throw new Error(
              "项目固定版本的注册文件被外部修改，请保留文件并重新检查。",
            );
          const source = mod.projectDescriptorText.replace(/^\uFEFF/, "");
          let content = source;
          for (const field of parseDocument(source)
            .assignments.filter((item) =>
              ["path", "archive", "remote_file_id", "pops_id"].includes(
                item.key,
              ),
            )
            .reverse())
            content = content.slice(0, field.start) + content.slice(field.end);
          await writeWithBackup(
            descriptor,
            marker +
              content.trim() +
              "\npath=" +
              quoted(mod.contentPath) +
              "\n",
          );
        }
        if (!descriptor) {
          descriptor =
            mod.managedDescriptorPath ||
            path.join(
              userData,
              "mod",
              "ironclad_ugc_" + mod.workshopId + ".mod",
            );
          let original = await readOptional(descriptor);
          if (original !== null && !original.startsWith(MANAGED_MARKER)) {
            descriptor = path.join(
              userData,
              "mod",
              "ironclad_ugc_" + mod.workshopId + "_" + randomUUID() + ".mod",
            );
            original = null;
          }
          const source = mod.descriptorText.replace(/^\uFEFF/, "");
          let content = source;
          for (const assignment of parseDocument(source)
            .assignments.filter((item) =>
              ["path", "archive", "remote_file_id"].includes(item.key),
            )
            .reverse()) {
            content =
              content.slice(0, assignment.start) +
              content.slice(assignment.end);
          }
          content =
            MANAGED_MARKER +
            content.trim() +
            "\npath=" +
            quoted(mod.contentPath) +
            "\nremote_file_id=" +
            quoted(mod.workshopId) +
            "\n";
          await writeWithBackup(descriptor, content);
        }
        enabledMods.push(forward(path.relative(userData, descriptor)));
      }
      for (const write of optionPlan.writes) {
        if (
          canonical(path.dirname(write.path)) !== canonical(userData) ||
          !["pdx_settings.txt", "pdx_settings.json", "settings.txt"].includes(
            path.basename(write.path),
          )
        )
          throw new Error("游戏设置写入路径不受支持。");
        await writeWithBackup(write.path, write.content);
      }
      const disabledDlcIds = playset.disabledDlcIds ?? settings.disabledDlcIds;
      await writeWithBackup(
        loadPath,
        JSON.stringify(
          {
            ...load,
            ...(disabledDlcIds === null
              ? {}
              : { disabled_dlcs: disabledDlcIds }),
            enabled_mods: enabledMods,
          },
          null,
          2,
        ),
      );
      const child = spawnProcess(executable, args, {
        cwd: settings.gameDirectory,
        detached: true,
        stdio: "ignore",
        windowsHide: false,
      });
      let launchRecordId = null;
      child.once("exit", (code) => {
        launchStatus = {
          ...launchStatus,
          running: false,
          // Contract 10.5: a test launch's exit is not "the last launch".
          lastExitCode: request.triage === true ? null : (code ?? null),
        };
        const exitedAt = new Date().toISOString();
        // The renderer's rule for "crashed" lives in src/launch-exit.mjs; the main
        // process uses the same one instead of keeping a second opinion.
        import("../src/launch-exit.mjs")
          .then(({ launchFailure }) => Boolean(launchFailure(code)))
          .catch(() => null)
          .then((crashed) => {
            if (launchRecordId)
              return launchRecords
                .update(launchRecordId, {
                  exit: { status: "exited", code: code ?? null, crashed },
                  exitedAt,
                })
                .catch(() => {});
            return undefined;
          })
          .finally(() => {
            options.onGameExit?.({
              pid: child.pid,
              code: code ?? null,
              recordId: launchRecordId,
              triageId:
                request.triage === true ? request.triageId || null : null,
              triageRound: request.triageRound ?? null,
              startedAt: launchStatus.startedAt,
              exitedAt,
            });
          });
      });
      await new Promise((resolve, reject) => {
        child.once("spawn", () => {
          launchStatus = {
            running: true,
            pid: child.pid,
            startedAt: new Date().toISOString(),
            lastExitCode: null,
          };
          resolve();
        });
        child.once("error", reject);
      });
      child.unref();
      // Contract 6.1: the record is written once the process really exists, so a
      // launch that fails before spawning leaves no trace.
      try {
        const record = await launchRecords.append(
          await launchRecordFor({
            metadata,
            playset,
            mods: await scanMods([]),
            campaignId: request.campaignId || null,
            note: request.note || null,
            triage:
              request.triage === true
                ? { triageId: request.triageId || null, round: request.triageRound }
                : null,
            result: {
              launchedAt: launchStatus.startedAt,
              performanceSessionId: null,
            },
          }),
        );
        launchRecordId = record.id;
      } catch {
        // A missing record only means "no changes view"; it must never fail a launch.
      }
      return {
        pid: child.pid,
        launchedAt: new Date().toISOString(),
        executable,
        // Contract 10.5: a test launch keeps the launcher open so the round can be answered.
        closeOnLaunch:
          request.triage === true
            ? false
            : settings.launcherPreferences.closeOnLaunch,
        performanceContext: {
          ...(performanceEnvironment
            ? { environment: performanceEnvironment }
            : {}),
          gameVersion: metadata.version || "",
          instanceId: settings.activeGameInstanceId,
          instanceName:
            settings.gameInstances.find(
              (item) => item.id === settings.activeGameInstanceId,
            )?.name || "",
          playsetId: playset.id,
          playsetName: playset.name,
          modCount: playset.modIds.length,
          launchMode: settings.launchMode,
        },
      };
    } catch (error) {
      let restoreFailed = false;
      // Nothing has been written yet when the previous configuration still reads
      // back unchanged; "已恢复原有…" would then claim a restore that never happened,
      // and the raw errno text ("EISDIR: illegal operation on a directory, read")
      // would reach the user unchanged because the i18n layer only maps known
      // strings. Both cases get their own sentence naming the file.
      const restoreNeeded = changedFiles.length > 0;
      for (const entry of changedFiles.reverse()) {
        try {
          if (entry.previous === null) await fs.unlink(entry.target);
          else await atomicWrite(entry.target, entry.previous);
        } catch {
          restoreFailed = true;
        }
      }
      if (restoreFailed)
        throw new Error(
          "启动失败，且无法完整恢复配置。请检查游戏文档目录中的 dlc_load.json.ironclad-backup-* 备份。",
        );
      if (!restoreNeeded) {
        // The very first write failed, so nothing was replaced — but a backup file
        // may already exist next to the target. Say "write", not "read": the read
        // path has its own message above. One complete sentence: the renderer only
        // translates whole known strings.
        throw new Error(
          ["EACCES", "EPERM", "EBUSY", "EROFS", "EISDIR"].includes(error.code)
            ? "无法写入游戏文档目录中的配置（dlc_load.json 等），未启动游戏；原有配置没有被替换。请检查该文件是否只读或被游戏/Steam 占用，处理后重新启动。"
            : "无法写入游戏文档目录中的配置（dlc_load.json 等），未启动游戏；原有配置没有被替换。请检查游戏文档目录的可用空间与访问权限，处理后重新启动。",
        );
      }
      const detail = ["EACCES", "EPERM"].includes(error.code)
        ? "请检查文件访问权限。"
        : "请确认游戏安装完整、Steam 已运行，且游戏文件未被占用。";
      throw new Error("未能启动游戏，已恢复原有模组配置和游戏设置。" + detail);
    }
  }

  async function officialPlaysets() {
    await loadSettings();
    await resolveUserData();
    const mods = await scanMods([]);
    const dlc = await gameSupport.readDlc(settings.gameDirectory, userData);
    return playsetTransfer.readOfficialPlaysets({
      userData,
      mods,
      dlc: dlc.items,
    });
  }

  async function importOfficial(ids) {
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.length > 100 ||
      ids.some((id) => typeof id !== "string")
    )
      throw new Error("请选择要导入的官方预设。");
    const source = await officialPlaysets();
    const wanted = new Set(ids);
    const selected = source.playsets.filter((item) =>
      wanted.has(item.sourceId),
    );
    if (selected.length !== wanted.size)
      throw new Error("官方预设已发生变化，请刷新列表后重试。");
    // The same duplicate-name rule as the file import: an official preset can carry a
    // name the profile already uses (re-importing the same official set, or one named
    // like a playset the user made), so each imported one takes the next free name.
    const taken = [...settings.playsets];
    const imported = selected.map((item) => {
      const playset = {
        ...item,
        id: "playset-" + randomUUID(),
        name: uniquePlaysetName(item.name, taken),
        origin: "paradox:" + item.sourceId,
      };
      taken.push(playset);
      return playset;
    });
    const active = imported.find((item) => item.isActive) || imported[0];
    await save({
      playsets: [...settings.playsets, ...imported],
      activePlaysetId: active.id,
    });
    return {
      state: await state(),
      importedCount: imported.length,
      warnings: source.warnings,
    };
  }

  async function importDocument(text) {
    await loadSettings();
    await resolveUserData();
    const mods = await scanMods([]);
    const parsed = playsetTransfer.parsePlaysetDocument(text, { mods });
    const playset = {
      ...parsed,
      // Round 44: importing a document whose name already exists (including a
      // re-import of your own export) used to append "自用" next to "自用" — the same
      // indistinguishable pair round 42 removed from copy/rename. The import path has
      // no dialog to ask in, so it takes the free name directly and reports it.
      name: uniquePlaysetName(parsed.name, settings.playsets),
      id: "playset-" + randomUUID(),
      origin: "file",
    };
    await save({
      playsets: [...settings.playsets, playset],
      activePlaysetId: playset.id,
    });
    return state();
  }

  async function exportDocument(id) {
    await loadSettings();
    await resolveUserData();
    const playset = settings.playsets.find((item) => item.id === id);
    if (!playset) throw new Error("找不到要导出的预设。");
    return playsetTransfer.serializePlayset({
      playset,
      mods: await scanMods([]),
    });
  }

  return {
    getState: () => serialized(state),
    // Main-process source adapter only. Avoid project-store reentrancy while
    // capturing a source or checking the selected game directory.
    getSourceState: () => state({ includeProjects: false }),
    // Main-process adapters that only need the game/user directory. The full
    // state scan reads every mod descriptor and shells out to tasklist.exe
    // (~350 ms on Windows); a background poll calling that once a second kept
    // the main process at ~50 % CPU while the launcher sat idle.
    getUserDataPaths: async () => {
      await loadSettings();
      const executable = settings.gameDirectory
        ? path.join(settings.gameDirectory, "hoi4.exe")
        : "";
      const found =
        !!executable && (await exists(executable, "file").catch(() => false));
      return { found, userData: await resolveUserData() };
    },
    getModThumbnail: (modId) => thumbnails.get(modId),
    // Main-process source for the wizard snapshot; reuses the same discovery rules.
    getOtherGameInstalls: () => serialized(otherGameInstalls),
    detectGame: () =>
      serialized(async () => {
        await loadSettings();
        steamRootsPromise = undefined;
        const found = await findGame();
        if (found) await save({ gameDirectory: found });
        const result = await state();
        if (!found)
          result.warnings.push("未在 Steam 库中找到游戏，请手动选择安装目录。");
        return result;
      }),
    saveSettings: (patch) => serialized(() => save(patch)),
    createGameInstance: (input) =>
      serialized(() => changeInstance("create", input)),
    switchGameInstance: (id) => serialized(() => changeInstance("switch", id)),
    renameGameInstance: (input) =>
      serialized(() => changeInstance("rename", input)),
    removeGameInstance: (id) => serialized(() => changeInstance("remove", id)),
    setModDisplayName: (input) =>
      serialized(async () => {
        await loadSettings();
        ensureWritable();
        if (
          !isObject(input) ||
          Object.keys(input).some(
            (key) => !["modId", "name", "kind"].includes(key),
          )
        )
          throw new Error("模组显示名称配置无效。");
        await resolveUserData();
        if (!(await scanMods([])).some((mod) => mod.id === input.modId))
          throw new Error("未找到此模组，请刷新后重试。");
        await save({
          modDisplayNames: {
            ...settings.modDisplayNames,
            [input.modId]: { name: input.name, kind: input.kind },
          },
        });
        return state();
      }),
    resetModDisplayName: (id) =>
      serialized(async () => {
        await loadSettings();
        ensureWritable();
        if (typeof id !== "string" || !id || id.length > 4096)
          throw new Error("模组标识无效。");
        const next = { ...settings.modDisplayNames };
        delete next[id];
        await save({ modDisplayNames: next });
        return state();
      }),
    forgetMod: (id, expectedUserData) =>
      serialized(async () => {
        await loadSettings();
        await resolveUserData();
        if (canonical(userData) !== canonical(expectedUserData))
          throw new Error("版本实例已变化，请刷新模组列表。");
        await save({
          playsets: settings.playsets.map((playset) => ({
            ...playset,
            modIds: playset.modIds.filter((key) => key !== id),
            modOrder: playset.modOrder.filter((key) => key !== id),
            modReferences: playset.modReferences.filter((ref) => ref.id !== id),
          })),
        });
        return state();
      }),
    removeLocalMod: (id) =>
      serialized(async () => {
        await loadSettings();
        ensureWritable();
        await resolveUserData();
        if ((await readLaunchStatus()).running)
          throw new Error("请先退出游戏，再删除模组。");
        const mods = await scanMods([]);
        const mod = mods.find((item) => item.id === id);
        if (!mod) throw new Error("未找到此模组，请刷新后重试。");
        const next = normalizeSettings({
          ...settings,
          playsets: settings.playsets.map((playset) => ({
            ...playset,
            modIds: playset.modIds.filter((key) => key !== id),
            modOrder: playset.modOrder.filter((key) => key !== id),
            modReferences: playset.modReferences.filter((ref) => ref.id !== id),
          })),
        });
        const removed = await modRemoval.removeLocalMod({
          userData,
          mod,
          mods,
          commit: async () => {
            await atomicWrite(settingsPath, JSON.stringify(next, null, 2));
            settings = next;
          },
        });
        return { ...removed, state: await state() };
      }),
    launchGame: (request) => serialized(() => launch(request)),
    getLaunchStatus: () => readLaunchStatus(),
    // Contract 6.1/6.2: what actually happened, and what changed since it happened.
    getLaunchRecords: (query) => launchRecords.list(query ?? {}),
    updateLaunchRecord: (id, patch) =>
      serialized(() => launchRecords.update(id, patch)),
    getLaunchChanges: () =>
      serialized(async () => {
        await loadSettings();
        await resolveUserData();
        const playset =
          settings.playsets.find(
            (item) => item.id === settings.activePlaysetId,
          ) || settings.playsets[0];
        if (!playset) return { baseline: null };
        const baseline = await launchRecords.baseline({
          instanceId: settings.activeGameInstanceId,
          playsetId: playset.id,
        });
        if (!baseline) return { baseline: null };
        const mods = await scanMods([]);
        const byId = new Map(mods.map((mod) => [mod.id, mod]));
        const members = [];
        const order = playset.modOrder.length
          ? playset.modOrder
          : playset.modIds;
        for (const id of order) {
          const mod = byId.get(id);
          if (!mod) continue;
          const { stamp, updatedAt } = await contentStamp(mod);
          members.push({
            id,
            name: mod.name,
            source: mod.source,
            enabled: playset.modIds.includes(id),
            stamp,
            updatedAt,
          });
        }
        const metadata = await gameSupport
          .readGameMetadata(settings.gameDirectory)
          .catch(() => ({}));
        return computeChanges({
          baseline,
          current: {
            members,
            enabledDlcIds: await enabledDlcIds(playset),
            gameVersion: metadata.version || "",
            launchMode: settings.launchMode,
          },
          libraryHas: (id) => byId.has(id),
        });
      }),
    settleLaunchRecords: () =>
      launchRecords.settleRunning({
        alive: async () => (await readLaunchStatus()).running,
      }),
    // Round 36: a deleted local mod used to vanish with only "删除操作已完成". The
    // trash that holds it is now listable, restorable and clearable.
    listModTrash: () =>
      serialized(async () => {
        await loadSettings();
        await resolveUserData();
        return modRemoval.listTrash({ userData, roots: await trashRoots() });
      }),
    restoreModTrash: (id) =>
      serialized(async () => {
        await loadSettings();
        ensureWritable();
        await resolveUserData();
        if ((await readLaunchStatus()).running)
          throw new Error("请先退出游戏，再恢复已删除的模组。");
        const result = await modRemoval.restoreTrash({
          userData,
          id,
          roots: await trashRoots(),
        });
        return { ...result, state: await state() };
      }),
    deleteModTrash: (id) =>
      serialized(async () => {
        await loadSettings();
        ensureWritable();
        await resolveUserData();
        if ((await readLaunchStatus()).running)
          throw new Error("请先退出游戏，再清理回收站。");
        return modRemoval.deleteTrash({ userData, id });
      }),
    getOfficialPlaysets: () => serialized(officialPlaysets),
    importOfficialPlaysets: (ids) => serialized(() => importOfficial(ids)),
    importPlayset: (text) => serialized(() => importDocument(text)),
    exportPlayset: (id) => serialized(() => exportDocument(id)),
    getCachePlan: () =>
      serialized(async () => {
        await loadSettings();
        await resolveUserData();
        return maintenance.getCachePlan({
          gameDirectory: settings.gameDirectory,
          userData,
        });
      }),
    listCacheBackups: () =>
      serialized(async () => {
        await loadSettings();
        await resolveUserData();
        return maintenance.listCacheBackups({ userData });
      }),
    clearCache: (targetIds) =>
      serialized(async () => {
        await loadSettings();
        ensureWritable();
        await resolveUserData();
        if ((await readLaunchStatus()).running)
          throw new Error("请先退出游戏，再清理缓存。");
        return maintenance.backupAndClearCache({
          gameDirectory: settings.gameDirectory,
          userData,
          targetIds,
        });
      }),
    restoreCacheBackup: (id) =>
      serialized(async () => {
        await loadSettings();
        ensureWritable();
        await resolveUserData();
        if ((await readLaunchStatus()).running)
          throw new Error("请先退出游戏，再恢复缓存备份。");
        return maintenance.restoreCacheBackup({ userData, id });
      }),
    deleteCacheBackup: (id) =>
      serialized(async () => {
        await loadSettings();
        ensureWritable();
        await resolveUserData();
        if ((await readLaunchStatus()).running)
          throw new Error("请先退出游戏，再删除缓存备份。");
        return maintenance.deleteCacheBackup({ userData, id });
      }),
    createLocalMod: (input) =>
      serialized(async () => {
        await loadSettings();
        ensureWritable();
        await resolveUserData();
        if ((await readLaunchStatus()).running)
          throw new Error("请先退出游戏，再创建本地模组。");
        const result = await modAuthoring.createLocalMod({ userData, input });
        return { mod: result, state: await state() };
      }),
    getLocalModMetadata: (id) =>
      serialized(async () => {
        await loadSettings();
        await resolveUserData();
        const mod = (await scanMods([])).find((item) => item.id === id);
        if (!mod) throw new Error("未找到此本地模组，请刷新后重试。");
        if (mod.projectId)
          throw new Error("本地项目的资料由项目管理，请在工作区编辑内容。");
        if (mod.source === "pdx")
          throw new Error(
            "已安装的 Paradox 模组由内容提供方管理，无法在此编辑。",
          );
        return modAuthoring.readLocalModMetadata({
          userData,
          descriptorPath: mod.localDescriptor || mod.descriptorPath,
        });
      }),
    updateLocalModMetadata: (id, input) =>
      serialized(async () => {
        await loadSettings();
        ensureWritable();
        await resolveUserData();
        if ((await readLaunchStatus()).running)
          throw new Error("请先退出游戏，再编辑本地模组资料。");
        const mod = (await scanMods([])).find((item) => item.id === id);
        if (!mod) throw new Error("未找到此本地模组，请刷新后重试。");
        if (mod.projectId)
          throw new Error("本地项目的资料由项目管理，请在工作区编辑内容。");
        if (mod.source === "pdx")
          throw new Error(
            "已安装的 Paradox 模组由内容提供方管理，无法在此编辑。",
          );
        const result = await modAuthoring.updateLocalModMetadata({
          userData,
          descriptorPath: mod.localDescriptor || mod.descriptorPath,
          input,
        });
        return { mod: result, state: await state() };
      }),
  };
}

module.exports = { createLauncherService };
