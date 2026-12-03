"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const data = require("./managed-data.cjs");
const {
  captureEnvironment,
  fingerprintMods,
  compareEnvironments,
  validateEnvironment,
} = require("./launch-environment.cjs");
const MAX_RECORD = 16 * 1024 ** 2;
const { computeChanges } = require("./launch-changes.cjs");
const clone = (v) => JSON.parse(JSON.stringify(v));
const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
function title(v) {
  if (
    typeof v !== "string" ||
    !v.trim() ||
    v.trim().length > 128 ||
    /[\0-\x1f]/.test(v)
  )
    throw new Error("战役名称须为 1 至 128 个字符。");
  return v.trim();
}
function notes(v = "") {
  if (
    typeof v !== "string" ||
    v.length > 4000 ||
    /[\0\x01-\x08\x0b\x0c\x0e-\x1f]/.test(v)
  )
    throw new Error("战役备注最多 4000 个字符。");
  return v;
}
function identifier(v) {
  if (!data.UUID.test(v || "")) throw new Error("战役标识无效。");
  return v;
}
function saveName(v) {
  if (
    typeof v !== "string" ||
    !v ||
    v.length > 1024 ||
    path.isAbsolute(v) ||
    /[\0-\x1f<>:"|?*]/.test(v) ||
    v
      .split(/[\\/]/)
      .some((p) => !p || p === "." || p === ".." || /[. ]$/.test(p)) ||
    !/\.hoi4$/i.test(v)
  )
    throw new Error("请选择当前版本存档目录中的 HOI4 本地存档。");
  return v.replace(/\\/g, "/");
}

// Save headers (contract 7.1). Only the first 64 KiB are read, and only text saves
// expose anything: binary or compressed saves return null, which the UI shows as
// "no country / no date" instead of guessing.
const HEADER_BYTES = 64 * 1024;
const HEADER_MOD_LIMIT = 500;

function parseSaveHeader(text) {
  if (typeof text !== "string" || !text.startsWith("HOI4txt")) return null;
  const lines = text.split("\n");
  const read = (name) => {
    const prefix = name + "=";
    for (const line of lines) {
      const value = line.trim();
      if (!value.startsWith(prefix)) continue;
      const raw = value.slice(prefix.length).trim();
      if (raw.length < 2 || raw[0] !== '"' || raw[raw.length - 1] !== '"')
        return null;
      return raw.slice(1, -1).trim();
    }
    return null;
  };
  // The mod list is one level deep: nested blocks (path, version) also start with a
  // quote, so only depth-1 lines that open a block count as mod names.
  const mods = [];
  const open = lines.findIndex((line) => line.trim().startsWith("mods="));
  if (open >= 0) {
    let depth = 1;
    for (const line of lines.slice(open + 1)) {
      const value = line.trim();
      if (value === "}") {
        depth -= 1;
        if (depth === 0) break;
        continue;
      }
      if (value.endsWith("{")) {
        if (depth === 1 && value.startsWith('"')) {
          const end = value.indexOf('"', 1);
          if (end > 1) mods.push(value.slice(1, end));
          if (mods.length >= HEADER_MOD_LIMIT) break;
        }
        depth += 1;
        continue;
      }
      if (mods.length >= HEADER_MOD_LIMIT) break;
    }
  }
  return {
    player: read("player"),
    date: read("date"),
    version: read("version"),
    mods,
  };
}

function createCampaignService({
  storageDirectory,
  launcher,
  isGameRunning = async () => false,
  now = () => new Date().toISOString(),
  launchRecords = null,
  freeze = null,
}) {
  const root = path.resolve(storageDirectory),
    records = path.join(root, "records");
  let queue = Promise.resolve(),
    busy = false,
    progress = null,
    aborter = null;
  const reviews = new Map();
  function serial(mutation, fn) {
    const task = queue.then(async () => {
      if (mutation && (await isGameRunning()))
        throw new Error("请先退出游戏，再修改战役档案或存档。");
      busy = true;
      try {
        return await fn();
      } finally {
        busy = false;
        progress = null;
        aborter = null;
      }
    });
    queue = task.catch(() => {});
    return task;
  }
  const recordPath = (id) => path.join(records, identifier(id) + ".json");
  function validate(value, id) {
    if (
      !object(value) ||
      value.schemaVersion !== 1 ||
      value.id !== id ||
      !data.UUID.test(id) ||
      title(value.name) !== value.name ||
      notes(value.notes) !== value.notes ||
      !path.isAbsolute(value.userData || "") ||
      typeof value.instanceId !== "string" ||
      !Array.isArray(value.backups) ||
      value.backups.length > 100 ||
      !Array.isArray(value.history) ||
      value.history.length > 20 ||
      !Number.isFinite(Date.parse(value.createdAt)) ||
      !Number.isFinite(Date.parse(value.updatedAt))
    )
      throw new Error("战役档案损坏，原始文件已保留。");
    saveName(value.filename);
    validateEnvironment(value.environment);
    for (const item of value.history) validateEnvironment(item.environment);
    for (const item of value.backups)
      if (
        !object(item) ||
        !data.UUID.test(item.id || "") ||
        !/^[a-f0-9]{64}$/.test(item.sha256 || "") ||
        !Number.isSafeInteger(item.bytes) ||
        item.bytes < 0 ||
        item.bytes > 4 * 1024 ** 3 ||
        !Number.isFinite(Date.parse(item.createdAt))
      )
        throw new Error("存档备份记录损坏，原始文件已保留。");
    return value;
  }
  async function load(id) {
    const bytes = await data.read(recordPath(id), MAX_RECORD);
    return { record: validate(JSON.parse(bytes), id), bytes };
  }
  async function save(record, previous = null) {
    validate(record, record.id);
    const bytes = Buffer.from(JSON.stringify(record, null, 2) + "\n");
    if (bytes.length > MAX_RECORD) throw new Error("战役记录超过大小限制。");
    await data.atomic(recordPath(record.id), bytes, previous);
  }
  async function context(record) {
    const state = await launcher.getState();
    if (
      record &&
      (record.instanceId !== state.settings.activeGameInstanceId ||
        !data.samePath(record.userData, state.paths.userData))
    )
      throw new Error("战役属于其他版本实例，请先切回对应版本。");
    return state;
  }
  async function savedFile(record, allowMissing = false) {
    const base = path.join(record.userData, "save games"),
      target = path.resolve(base, saveName(record.filename));
    if (!data.inside(base, target))
      throw new Error("存档路径超出当前版本目录。");
    try {
      await data.file(target, 4 * 1024 ** 3);
    } catch (error) {
      if (!(allowMissing && error.code === "ENOENT")) throw error;
    }
    return target;
  }
  async function capture(state) {
    aborter = new AbortController();
    try {
      const fingerprints = await fingerprintMods(state, {
        signal: aborter.signal,
        onProgress: (value) => {
          progress = value;
        },
      });
      return captureEnvironment(state, { fingerprints });
    } finally {
      aborter = null;
      progress = null;
    }
  }
  async function scanRecords(state) {
    let entries;
    try {
      await data.directory(records);
      entries = await fs.readdir(records, { withFileTypes: true });
    } catch (error) {
      if (error.code === "ENOENT")
        return { campaigns: [], notices: [], otherInstances: 0 };
      throw error;
    }
    const selected = entries.filter(
      (e) =>
        data.UUID.test(e.name.replace(/\.json$/, "")) &&
        e.name.endsWith(".json"),
    );
    if (selected.length > 500)
      throw new Error("战役档案超过 500 项，请整理后重试。");
    let totalRecordBytes = 0;
    const campaigns = [],
      notices = [];
    // Round 47: campaigns belonging to another version instance were skipped with a bare
    // `continue`, so switching versions emptied the list with no explanation — the user
    // had just bound two campaigns and the page simply said none existed. Count them so
    // the list can say where they went.
    let otherInstances = 0;
    for (const entry of selected) {
      try {
        const stat = await data.file(
          recordPath(entry.name.slice(0, -5)),
          MAX_RECORD,
        );
        totalRecordBytes += stat.size;
        if (totalRecordBytes > 64 * 1024 ** 2)
          throw new Error("战役档案总量超过读取限制，请整理后重试。");
        const { record } = await load(entry.name.slice(0, -5));
        if (
          record.instanceId !== state.settings.activeGameInstanceId ||
          !data.samePath(record.userData, state.paths.userData)
        ) {
          otherInstances += 1;
          continue;
        }
        let available = true;
        try {
          await savedFile(record);
        } catch {
          available = false;
        }
        const derived = await campaignStatus(record, state, available);
        let header = null;
        if (available) {
          try {
            header = await readHeader(await savedFile(record));
          } catch {
            header = null;
          }
        }
        campaigns.push({
          ...record,
          available,
          status: derived.status,
          comparison: derived.comparison,
          playtime: derived.playtime,
          country: header?.player ?? null,
          gameDate: header?.date ?? null,
          changes: compareEnvironments(
            record.environment,
            captureEnvironment(state),
          ).filter((c) => c.kind !== "unverified"),
        });
      } catch {
        notices.push("部分战役档案无法读取，原始文件已保留。");
      }
    }
    return {
      campaigns: campaigns.sort((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt),
      ),
      notices: [...new Set(notices)],
      otherInstances,
    };
  }
  async function review(id) {
    const { record, bytes } = await load(id),
      state = await context(record);
    await savedFile(record);
    const environment = await capture(state);
    const refreshed = await context(record);
    if (
      captureEnvironment(refreshed).configurationId !==
      captureEnvironment(state).configurationId
    )
      throw new Error("配置在检查期间发生变化，请重新检查。");
    const reviewId = randomUUID();
    const result = {
      reviewId,
      campaign: record,
      environment,
      changes: compareEnvironments(record.environment, environment),
      checkedAt: now(),
    };
    reviews.set(reviewId, {
      id,
      configurationId: environment.configurationId,
      recordDigest: data.sha256(bytes),
      expires: Date.now() + 10 * 60 * 1000,
    });
    if (reviews.size > 20) reviews.delete(reviews.keys().next().value);
    return result;
  }
  async function backupInner(record, source) {
    if (record.backups.length >= 100)
      throw new Error("此战役已保留 100 份备份，请先导出整理。");
    const id = randomUUID(),
      target = path.join(root, "backups", record.id, id + ".hoi4");
    const proof = await data.copyFile(source, target);
    const item = { id, ...proof, createdAt: now() };
    record.backups.push(item);
    return item;
  }

  // Discovery (contract 7.1): unbound, not dismissed .hoi4 files in this instance,
  // newest first, six at a time, with whatever the header exposes.
  const dismissedPath = path.join(root, "dismissed.json");
  async function readDismissed(instanceId) {
    try {
      const parsed = JSON.parse(await fs.readFile(dismissedPath, "utf8"));
      const list = parsed?.[instanceId];
      return Array.isArray(list) ? list.filter((n) => typeof n === "string") : [];
    } catch {
      return [];
    }
  }
  async function writeDismissed(instanceId, list) {
    let parsed = {};
    try {
      parsed = JSON.parse(await fs.readFile(dismissedPath, "utf8"));
    } catch {
      parsed = {};
    }
    const capped = [...new Set(list)].slice(-5000);
    parsed[instanceId] = capped;
    const target = dismissedPath + "." + randomUUID().slice(0, 8) + ".tmp";
    await fs.mkdir(root, { recursive: true });
    await fs.writeFile(target, JSON.stringify(parsed, null, 2) + "\n", "utf8");
    await fs.rename(target, dismissedPath);
    return capped;
  }
  async function readHeader(absolute) {
    let handle;
    try {
      handle = await fs.open(absolute, "r");
      const buffer = Buffer.alloc(HEADER_BYTES);
      const { bytesRead } = await handle.read(buffer, 0, HEADER_BYTES, 0);
      return parseSaveHeader(buffer.subarray(0, bytesRead).toString("utf8"));
    } catch {
      return null;
    } finally {
      await handle?.close().catch(() => {});
    }
  }
  async function discoverSaves(state) {
    const base = path.join(state.paths.userData, "save games");
    const bound = new Set(
      (await scanRecords(state)).campaigns.map((c) => c.filename.toLowerCase()),
    );
    const dismissed = await readDismissed(state.settings.activeGameInstanceId);
    const entries = await fs.readdir(base, { withFileTypes: true }).catch(() => []);
    const found = [];
    for (const entry of entries) {
      if (!entry.isFile() || !/\.hoi4$/i.test(entry.name)) continue;
      if (bound.has(entry.name.toLowerCase())) continue;
      if (dismissed.includes(entry.name)) continue;
      const absolute = path.join(base, entry.name);
      const stat = await fs.stat(absolute).catch(() => null);
      if (!stat || !stat.isFile()) continue;
      found.push({
        filename: entry.name,
        modifiedAt: new Date(stat.mtimeMs).toISOString(),
        absolute,
      });
    }
    found.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
    const total = found.length;
    const items = [];
    for (const file of found.slice(0, 6))
      items.push({
        filename: file.filename,
        modifiedAt: file.modifiedAt,
        header: await readHeader(file.absolute),
      });
    return { items, total };
  }

  async function bindPath(state, { savePath, name, notes: remark = "" }) {
      if (!state.game.found)
        throw new Error("请先选择有效的 HOI4 游戏目录。");
      const base = path.join(state.paths.userData, "save games");
      if (!path.isAbsolute(savePath || "") || !data.inside(base, savePath))
        throw new Error("请选择当前版本存档目录中的 HOI4 本地存档。");
      const filename = saveName(path.relative(base, savePath));
      const list = await scanRecords(state);
      if (
        list.campaigns.some(
          (c) => c.filename.toLowerCase() === filename.toLowerCase(),
        )
      )
        throw new Error("这个存档已经有战役档案，请选择已有档案。");
      const record = {
        schemaVersion: 1,
        id: randomUUID(),
        name: title(name || path.basename(filename, ".hoi4")),
        notes: notes(remark),
        instanceId: state.settings.activeGameInstanceId,
        userData: state.paths.userData,
        filename,
        createdAt: now(),
        updatedAt: now(),
        environment: await capture(state),
        history: [],
        backups: [],
      };
      await backupInner(record, await savedFile(record));
      const current = await context(record);
      if (
        captureEnvironment(current).configurationId !==
        captureEnvironment(state).configurationId
      )
        throw new Error("配置在检查期间发生变化，请重新检查。");
      await save(record);
      return record;

  }


  // Status and comparison against the last time this campaign was played (7.2).
  // The baseline is the newest launch record attributed to the campaign; before the
  // first play it is the environment captured when the save was bound.
  async function stampFor(mod) {
    try {
      const info = await fs.stat(mod.contentPath);
      let size = 0;
      let descriptorTime = 0;
      if (mod.descriptorPath) {
        const stat = await fs.stat(mod.descriptorPath).catch(() => null);
        size = stat?.size ?? 0;
        descriptorTime = Math.trunc(stat?.mtimeMs ?? 0);
      }
      return 'fs:' + Math.trunc(info.mtimeMs) + ':' + size + ':' + descriptorTime;
    } catch {
      return null;
    }
  }
  async function currentMembers(state) {
    const playset =
      state.settings.playsets.find(
        (item) => item.id === state.settings.activePlaysetId,
      ) || state.settings.playsets[0];
    if (!playset) return [];
    const byId = new Map((state.mods || []).map((mod) => [mod.id, mod]));
    const order = playset.modOrder.length ? playset.modOrder : playset.modIds;
    const members = [];
    for (const id of order) {
      const mod = byId.get(id);
      if (!mod) continue;
      members.push({
        id,
        name: mod.name || id,
        source: mod.source,
        enabled: playset.modIds.includes(id),
        stamp: await stampFor(mod),
        updatedAt: null,
      });
    }
    return members;
  }
  function baseMembers(record) {
    const environment = record.environment;
    const enabled = new Set(environment.playset.modIds || []);
    return (environment.mods || []).map((mod) => ({
      id: mod.id,
      name: mod.name,
      source: mod.source,
      enabled: enabled.has(mod.id),
      stamp: mod.stamp ?? null,
      updatedAt: null,
    }));
  }
  function sameOptions(before = {}, after = {}) {
    let count = 0;
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)]))
      if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) count += 1;
    return count;
  }
  async function campaignStatus(record, state, playable) {
    const playtime = { totalMs: 0, sessions: 0, lastPlayedAt: null };
    let baseline = null;
    if (launchRecords) {
      const list = await launchRecords({ campaignId: record.id, limit: 200 }).catch(
        () => [],
      );
      for (const item of list) {
        if (item.purpose === "triage") continue;
        playtime.sessions += 1;
        playtime.lastPlayedAt ??= item.startedAt;
        if (item.exit?.status === "exited" && item.exitedAt)
          playtime.totalMs += Math.max(
            0,
            Date.parse(item.exitedAt) - Date.parse(item.startedAt),
          );
      }
      baseline = list.find((item) => item.purpose !== "triage") || null;
    }
    const missing = [];
    const comparison = [];
    const byId = new Map((state.mods || []).map((mod) => [mod.id, mod]));
    if (!baseline) {
      for (const mod of baseMembers(record)) {
        if (!mod.enabled) continue;
        const current = byId.get(mod.id);
        if (!current)
          missing.push({ name: mod.name, source: mod.source, reason: "unsubscribed" });
        else if (current.available === false)
          missing.push({ name: mod.name, source: mod.source, reason: "file-missing" });
      }
      for (const item of missing) comparison.push({ kind: "missing", ...item });
      comparison.push({ kind: "baseline-new" });
    } else {
      const members = await currentMembers(state);
      const baselineMembers = baseline.members || [];
      const enabledBaseline = baselineMembers.filter((member) => member.enabled);
      const currentById = new Map(members.map((member) => [member.id, member]));
      for (const member of enabledBaseline) {
        const current = currentById.get(member.id);
        if (!current) {
          missing.push({
            name: member.name,
            source: member.source,
            reason: byId.get(member.id) ? "file-missing" : "unsubscribed",
          });
          continue;
        }
        if (!current.stamp || !member.stamp || current.stamp === member.stamp)
          continue;
        comparison.push({
          kind: "updated",
          name: member.name,
          source: member.source,
          updatedAt: member.updatedAt ?? null,
        });
      }
      for (const item of missing) comparison.push({ kind: "missing", ...item });
      const playset =
        state.settings.playsets.find(
          (entry) => entry.id === state.settings.activePlaysetId,
        ) || state.settings.playsets[0];
      const changes = computeChanges({
        baseline: {
          id: baseline.id,
          startedAt: baseline.startedAt,
          playsetName: baseline.playsetName,
          exit: baseline.exit,
          members: baselineMembers,
          dlcIds: baseline.dlcIds || [],
          gameVersion: baseline.gameVersion || "",
          launchMode: baseline.launchMode || "normal",
        },
        current: {
          members,
          enabledDlcIds: (state.dlc?.items || [])
            .filter((item) => item.installed && item.enabled)
            .map((item) => item.id),
          gameVersion: state.game?.version || "",
          launchMode: state.settings.launchMode || "normal",
        },
        libraryHas: (id) => byId.has(id),
      });
      for (const item of changes.items)
        if (item.kind !== "updated") comparison.push(item);
      const settings = sameOptions(
        baseline.gameOptions || {},
        state.gameOptions?.values || {},
      );
      if (settings) comparison.push({ kind: "settings", count: settings });
      const aspects = [];
      if (!changes.items.some((item) => item.kind === "moved")) aspects.push("order");
      if (!changes.items.some((item) => item.kind === "dlc")) aspects.push("dlc");
      if (!changes.items.some((item) => item.kind === "game")) aspects.push("game");
      comparison.push({ kind: "unchanged", aspects });
    }
    const updatedCount = comparison.filter((item) => item.kind === "updated").length;
    const configCount = comparison.filter((item) =>
      ["added", "removed", "moved", "disabled", "enabled", "dlc", "mode", "settings"].includes(
        item.kind,
      ),
    ).length;
    let status;
    if (!playable) status = { kind: "save-missing" };
    else if (missing.length) status = { kind: "mods-missing", count: missing.length };
    else if (record.frozen) status = { kind: "frozen" };
    else if (updatedCount) status = { kind: "mods-updated", count: updatedCount };
    else if (configCount) status = { kind: "config-changed", count: configCount };
    else if (!baseline) status = { kind: "new" };
    else status = { kind: "same" };
    return { status, comparison, playtime, missing };
  }


  function uniqueName(base, taken) {
    if (!taken.has(base)) return base;
    for (let index = 2; index < 100; index += 1) {
      const candidate = base + " (" + index + ")";
      if (!taken.has(candidate)) return candidate;
    }
    throw new Error("播放集数量过多，请先整理。");
  }
  function playsetMatchesBaseline(playset, baseline, state) {
    const order = playset.modOrder.length ? playset.modOrder : playset.modIds;
    const baselineOrder = (baseline.members || []).map((member) => member.id);
    if (order.length !== baselineOrder.length) return false;
    if (order.some((id, index) => id !== baselineOrder[index])) return false;
    const enabled = new Set(playset.modIds);
    const baselineEnabled = new Set(
      (baseline.members || []).filter((member) => member.enabled).map((m) => m.id),
    );
    if (enabled.size !== baselineEnabled.size) return false;
    for (const id of baselineEnabled) if (!enabled.has(id)) return false;
    const wanted = new Set(baseline.dlcIds || []);
    const installed = (state.dlc?.items || []).filter((item) => item.installed);
    const effective =
      playset.disabledDlcIds === null || playset.disabledDlcIds === undefined
        ? installed.filter((item) => item.enabled).map((item) => item.id)
        : installed
            .filter((item) => !playset.disabledDlcIds.includes(item.id))
            .map((item) => item.id);
    if (effective.length !== wanted.size) return false;
    return effective.every((id) => wanted.has(id));
  }
  async function baselineFor(record) {
    if (!launchRecords) return null;
    const list = await launchRecords({ campaignId: record.id, limit: 200 }).catch(
      () => [],
    );
    return list.find((item) => item.purpose !== "triage") || null;
  }
  async function prepareContinue(id) {
    const { record } = await load(id);
    const state = await context(record);
    const baseline = await baselineFor(record);
    const previousPlaysetId = state.settings.activePlaysetId;
    if (!baseline)
      return {
        playsetId: previousPlaysetId,
        created: false,
        previousPlaysetId,
        skippedNames: [],
        gameVersion: null,
      };
    const version =
      baseline.gameVersion && baseline.gameVersion !== state.game.version
        ? { from: baseline.gameVersion, to: state.game.version || "" }
        : null;
    const target = state.settings.playsets.find(
      (item) => item.id === baseline.playsetId,
    );
    if (target && playsetMatchesBaseline(target, baseline, state)) {
      await launcher.saveSettings({ activePlaysetId: target.id });
      return {
        playsetId: target.id,
        created: false,
        previousPlaysetId,
        skippedNames: [],
        gameVersion: version,
      };
    }
    if (state.settings.playsets.length >= 100)
      throw new Error("播放集已达 100 项，请先整理。");
    const byId = new Map((state.mods || []).map((mod) => [mod.id, mod]));
    const modOrder = [];
    const modIds = [];
    const modReferences = [];
    const skippedNames = [];
    for (const member of baseline.members || []) {
      const mod = byId.get(member.id);
      if (mod && mod.available !== false) {
        modOrder.push(member.id);
        if (member.enabled) modIds.push(member.id);
        continue;
      }
      if (member.source === "workshop" || member.source === "pdx") {
        modOrder.push(member.id);
        if (member.enabled) modIds.push(member.id);
        modReferences.push({
          id: member.id,
          name: member.name,
          source: member.source,
          remoteId: member.remoteId ?? null,
          version: null,
        });
        continue;
      }
      skippedNames.push(member.name);
    }
    const allowedDlc = new Set(baseline.dlcIds || []);
    const playset = {
      id: "campaign-" + randomUUID(),
      name: uniqueName(
        record.name.slice(0, 100) + " · 当时的配置",
        new Set(state.settings.playsets.map((item) => item.name)),
      ),
      modIds,
      modOrder,
      modReferences,
      disabledDlcIds: (state.dlc?.items || [])
        .filter((item) => item.installed && !allowedDlc.has(item.id))
        .map((item) => item.id),
      unmappedDlcIds: [],
    };
    await launcher.saveSettings({
      playsets: [...state.settings.playsets, playset],
      activePlaysetId: playset.id,
    });
    return {
      playsetId: playset.id,
      created: true,
      previousPlaysetId,
      skippedNames,
      gameVersion: version,
    };
  }


  // Freezing (contract 7.4): copy the Steam mods a save actually ran with into local
  // projects, then point a new playset at those copies. Everything is undone if any
  // step fails or the user cancels, so a failed freeze never leaves half a playset.
  let freezeProgress = null;
  let freezeAborter = null;
  async function treeBytes(target, budget = 8 * 1024 ** 3) {
    let total = 0;
    const walk = async (current) => {
      if (total > budget) return;
      const entries = await fs.readdir(current, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        const next = path.join(current, entry.name);
        if (entry.isDirectory()) await walk(next);
        else if (entry.isFile()) {
          const stat = await fs.stat(next).catch(() => null);
          if (stat) total += stat.size;
        }
      }
    };
    await walk(target);
    return total;
  }
  async function planFreeze(id) {
    const { record } = await load(id);
    const state = await context(record);
    const baseline = await baselineFor(record);
    const members = baseline ? baseline.members || [] : baseMembers(record);
    const byId = new Map((state.mods || []).map((mod) => [mod.id, mod]));
    const mods = [];
    let bytes = 0;
    for (const member of members) {
      if (!member.enabled || member.source !== "workshop") continue;
      const mod = byId.get(member.id);
      if (!mod || mod.available === false || mod.projectId) continue;
      const size = mod.contentPath ? await treeBytes(mod.contentPath) : 0;
      mods.push({ modId: mod.id, name: mod.name || member.name, bytes: size });
      bytes += size;
    }
    return { mods, modCount: mods.length, bytes };
  }
  async function freezeCampaign(id) {
    if (!freeze) throw new Error("当前环境不支持冻结战役。");
    if (freezeAborter) throw new Error("已经有一个冻结在进行中。");
    const { record, bytes } = await load(id);
    const state = await context(record);
    // Read the current playset before anything writes: the state object is live.
    const previousPlaysetId = state.settings.activePlaysetId;
    const plan = await planFreeze(id);
    const baseline = await baselineFor(record);
    const aborter = new AbortController();
    freezeAborter = aborter;
    freezeProgress = {
      running: true,
      done: 0,
      total: plan.modCount,
      currentName: "",
      bytesDone: 0,
      bytesTotal: plan.bytes,
    };
    const created = [];
    // projectId -> the library id it was copied from, so the frozen playset can be
    // built from the recorded members rather than from names.
    const copiedFrom = new Map();
    try {
      for (const mod of plan.mods) {
        if (aborter.signal.aborted) throw new Error("冻结已取消。");
        freezeProgress = {
          ...freezeProgress,
          currentName: mod.name,
        };
        const project = await freeze.createProject({
          modId: mod.modId,
          name: mod.name,
        });
        created.push(project.id);
        copiedFrom.set(project.id, mod.modId);
        freezeProgress = {
          ...freezeProgress,
          done: freezeProgress.done + 1,
          bytesDone: freezeProgress.bytesDone + mod.bytes,
        };
      }
      if (aborter.signal.aborted) throw new Error("冻结已取消。");
      const rescan = await launcher.getState();
      const byProject = new Map(
        (rescan.mods || [])
          .filter((mod) => mod.projectId && created.includes(mod.projectId))
          .map((mod) => [mod.projectId, mod.id]),
      );
      const modOrder = [];
      const modIds = [];
      const missing = [];
      for (const member of (baseline ? baseline.members : baseMembers(record)) || []) {
        const projectId = [...copiedFrom.entries()].find(
          ([, sourceId]) => sourceId === member.id,
        )?.[0];
        const replacement =
          (projectId ? byProject.get(projectId) : null) ??
          byProject.get(member.projectId);
        if (replacement) {
          modOrder.push(replacement);
          if (member.enabled) modIds.push(replacement);
          continue;
        }
        if (member.enabled) missing.push(member.name);
      }
      // Only the copied mods are members of the frozen playset: the point is to load
      // exactly these local copies, not the Steam originals next to them.
      void missing;
      const frozenOrder = modOrder.filter((modId) => modIds.includes(modId));
      const playset = {
        id: "campaign-" + randomUUID(),
        name: uniqueName(
          record.name.slice(0, 100) + " · 冻结",
          new Set(rescan.settings.playsets.map((item) => item.name)),
        ),
        modIds: [...modIds],
        modOrder: frozenOrder,
        modReferences: [],
        disabledDlcIds: (rescan.dlc?.items || [])
          .filter(
            (item) =>
              item.installed && !(baseline?.dlcIds || []).includes(item.id),
          )
          .map((item) => item.id),
        unmappedDlcIds: [],
      };
      await launcher.saveSettings({
        playsets: [...rescan.settings.playsets, playset],
        activePlaysetId: playset.id,
      });
      record.frozen = {
        projectIds: [...created],
        playsetId: playset.id,
        previousPlaysetId,
        frozenAt: now(),
      };
      record.updatedAt = now();
      await save(record, bytes);
      return { ...record.frozen, playsetName: playset.name };
    } catch (error) {
      for (const projectId of created.reverse())
        await freeze.deleteProject(projectId).catch(() => {});
      throw error;
    } finally {
      freezeAborter = null;
      freezeProgress = null;
    }
  }

  return {
    isBusy: () => busy,
    setNextNote: (id, text) =>
      serial(true, async () => {
        if (typeof text !== "string" || text.length > 200)
          throw new Error("给下一次游玩的备注最多 200 个字。");
        const { record, bytes } = await load(id);
        await context(record);
        record.nextNote = text.trim() || null;
        record.updatedAt = now();
        await save(record, bytes);
        return record;
      }),
    takeNextNote: (id) =>
      serial(false, async () => {
        const { record, bytes } = await load(id);
        await context(record);
        const note = record.nextNote || null;
        if (!note) return null;
        record.nextNote = null;
        record.updatedAt = now();
        await save(record, bytes);
        return note;
      }),
    log: (id) =>
      serial(false, async () => {
        const { record } = await load(id);
        await context(record);
        const entries = [];
        let gameDate = null;
        try {
          gameDate = (await readHeader(await savedFile(record)))?.date ?? null;
        } catch {
          gameDate = null;
        }
        if (launchRecords) {
          const list = await launchRecords({ campaignId: record.id, limit: 200 }).catch(
            () => [],
          );
          for (const item of list) {
            const durationMs =
              item.exit?.status === "exited" && item.exitedAt
                ? Math.max(0, Date.parse(item.exitedAt) - Date.parse(item.startedAt))
                : null;
            entries.push({
              ...item,
              durationMs,
              gameDate: item.gameDate ?? gameDate,
            });
          }
        }
        return { entries, nextNote: record.nextNote ?? null, gameDate };
      }),
    // Contract 7.5: a plain launch belongs to the campaign whose save changed while
    // it ran, but only when exactly one campaign qualifies.
    attributeLaunch: ({ startedAt, exitedAt } = {}) =>
      serial(false, async () => {
        const from = Date.parse(startedAt);
        const to = Date.parse(exitedAt);
        if (!Number.isFinite(from) || !Number.isFinite(to) || to < from)
          return { campaignId: null };
        const state = await context();
        const base = path.join(state.paths.userData, "save games");
        let entries = [];
        try {
          entries = await fs.readdir(records, { withFileTypes: true });
        } catch {
          entries = [];
        }
        const candidates = [];
        for (const entry of entries) {
          if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
          try {
            const { record } = await load(entry.name.slice(0, -5));
            if (record.instanceId !== state.settings.activeGameInstanceId)
              continue;
            const target = path.resolve(base, saveName(record.filename));
            const stat = await fs.stat(target).catch(() => null);
            if (!stat) continue;
            if (stat.mtimeMs >= from && stat.mtimeMs <= to)
              candidates.push(record.id);
          } catch {
            continue;
          }
        }
        return candidates.length === 1
          ? { campaignId: candidates[0] }
          : { campaignId: null, ambiguous: candidates.length };
      }),
    planFreeze: (id) => serial(false, () => planFreeze(id)),
    freeze: (id) => serial(true, () => freezeCampaign(id)),
    getFreezeProgress: () =>
      freezeProgress
        ? { ...freezeProgress }
        : {
            running: false,
            done: 0,
            total: 0,
            currentName: "",
            bytesDone: 0,
            bytesTotal: 0,
          },
    cancelFreeze: () => {
      if (!freezeAborter) return false;
      freezeAborter.abort();
      return true;
    },
    unfreeze: (id) =>
      serial(true, async () => {
        const { record, bytes } = await load(id);
        const state = await context(record);
        if (!record.frozen) throw new Error("这个战役没有冻结。");
        const previous = record.frozen.previousPlaysetId;
        delete record.frozen;
        record.updatedAt = now();
        await save(record, bytes);
        if (
          previous &&
          state.settings.playsets.some((item) => item.id === previous)
        )
          await launcher.saveSettings({ activePlaysetId: previous });
        return record;
      }),
    prepareContinue: (id) => serial(true, () => prepareContinue(id)),
    discover: () => serial(false, async () => discoverSaves(await context())),
    // Drop-import undo (contract 12.4): removing a record forgets the campaign but
    // leaves the save file alone; the caller decides whether to delete a copy.
    remove: (id) =>
      serial(true, async () => {
        const { record } = await load(id);
        await fs.rm(recordPath(record.id || id), { force: true });
        return { id: record.id || id };
      }),
    bindFile: ({ filename, name } = {}) =>
      serial(true, async () => {
        const state = await context();
        const base = path.join(state.paths.userData, "save games");
        const relative = saveName(filename);
        const target = path.resolve(base, relative);
        if (!data.inside(base, target))
          throw new Error("请选择当前版本存档目录中的 HOI4 本地存档。");
        await data.file(target, 4 * 1024 ** 3);
        return bindPath(state, { savePath: target, name, notes: "" });
      }),
    dismiss: ({ filenames } = {}) =>
      serial(true, async () => {
        const state = await context();
        if (!Array.isArray(filenames) || filenames.length > 5000)
          throw new Error("要忽略的存档列表无效。");
        const names = filenames.map((item) => saveName(item));
        const previous = await readDismissed(state.settings.activeGameInstanceId);
        return {
          dismissed: await writeDismissed(
            state.settings.activeGameInstanceId,
            [...previous, ...names],
          ),
        };
      }),
    getProgress: () => ({ busy, progress, canCancel: !!aborter }),
    cancel: () => {
      if (!aborter) return false;
      aborter.abort();
      return true;
    },
    list: () => serial(false, async () => scanRecords(await context())),
    bind: ({ savePath, name, notes: remark = "" }) =>
      serial(true, async () => bindPath(await context(), { savePath, name, notes: remark })),
    update: (id, input) =>
      serial(true, async () => {
        if (
          !object(input) ||
          Object.keys(input).some((k) => !["name", "notes"].includes(k))
        )
          throw new Error("战役编辑参数无效。");
        const { record, bytes } = await load(id);
        await context(record);
        record.name = title(input.name);
        record.notes = notes(input.notes);
        record.updatedAt = now();
        await save(record, bytes);
        return record;
      }),
    review: (id) => serial(false, () => review(id)),
    reviewCurrent: () =>
      serial(false, async () => {
        const state = await context(),
          current = state.continueGame;
        if (!current?.available || current.remote) return null;
        const { campaigns, notices } = await scanRecords(state);
        const found = campaigns.find(
          (c) =>
            c.filename.toLowerCase() ===
            current.filename.replace(/\\/g, "/").toLowerCase(),
        );
        if (found) return review(found.id);
        if (notices.length) throw new Error(notices[0]);
        return null;
      }),
    resolveContinue: (id, reviewId) =>
      serial(false, async () => {
        const checked = reviews.get(reviewId);
        if (!checked || checked.id !== id || checked.expires < Date.now())
          throw new Error("检查结果已过期，请重新检查战役配置。");
        const { record, bytes } = await load(id),
          state = await context(record);
        if (data.sha256(bytes) !== checked.recordDigest)
          throw new Error("战役记录已变化，请重新检查后继续。");
        await savedFile(record);
        const environment = await capture(state);
        const latest = await context(record);
        if (
          environment.configurationId !== checked.configurationId ||
          captureEnvironment(latest).configurationId !==
            captureEnvironment(state).configurationId
        )
          throw new Error("配置已变化，请重新检查后继续。");
        reviews.delete(reviewId);
        return { filename: record.filename, title: record.name, environment };
      }),
    acceptEnvironment: (id) =>
      serial(true, async () => {
        const { record, bytes } = await load(id),
          state = await context(record);
        record.history.push({
          at: record.updatedAt,
          environment: record.environment,
        });
        record.history = record.history.slice(-20);
        record.environment = await capture(state);
        const latest = await context(record);
        if (
          captureEnvironment(latest).configurationId !==
          captureEnvironment(state).configurationId
        )
          throw new Error("配置在检查期间发生变化，请重新检查。");
        record.updatedAt = now();
        await save(record, bytes);
        return record;
      }),
    restoreConfiguration: (id) =>
      serial(true, async () => {
        const { record } = await load(id),
          state = await context(record),
          env = record.environment;
        if (state.settings.playsets.length >= 100)
          throw new Error("播放集已达 100 项，请先整理。");
        const playset = {
          ...clone(env.playset),
          id: "campaign-" + randomUUID(),
          name: title(record.name.slice(0, 110) + " · 恢复配置"),
          disabledDlcIds: (state.dlc?.items || [])
            .filter((d) => !env.dlcIds.includes(d.id))
            .map((d) => d.id),
        };
        await launcher.saveSettings({
          playsets: [...state.settings.playsets, playset],
          activePlaysetId: playset.id,
          gameOptions: env.gameOptions,
          launchMode: env.launchMode,
        });
        return launcher.getState();
      }),
    backup: (id) =>
      serial(true, async () => {
        const { record, bytes } = await load(id);
        await context(record);
        const result = await backupInner(record, await savedFile(record));
        record.updatedAt = now();
        await save(record, bytes);
        return result;
      }),
    restoreBackup: (id, backupId) =>
      serial(true, async () => {
        const { record, bytes } = await load(id);
        await context(record);
        const item = record.backups.find((b) => b.id === identifier(backupId));
        if (!item) throw new Error("找不到选中的存档备份。");
        const source = path.join(root, "backups", id, item.id + ".hoi4");
        const proof = await data.digestFile(source);
        if (proof.bytes !== item.bytes || proof.sha256 !== item.sha256)
          throw new Error("备份摘要不匹配，现有存档未修改。");
        const target = await savedFile(record, true);
        let current = null;
        try {
          current = await data.digestFile(target);
          await backupInner(record, target);
        } catch (e) {
          if (e.code !== "ENOENT") throw e;
        }
        // Persist the rescue backup before replacing the player's current save.
        record.updatedAt = now();
        await save(record, bytes);
        const temporary = path.join(
          path.dirname(target),
          ".ironclad-restore-" + randomUUID(),
        );
        const copied = await data.copyFile(source, temporary);
        if (copied.sha256 !== item.sha256)
          throw new Error("备份在恢复期间发生变化，现有存档未修改。");
        let latest = null;
        try {
          latest = await data.digestFile(target);
        } catch (e) {
          if (e.code !== "ENOENT") throw e;
        }
        if (JSON.stringify(current) !== JSON.stringify(latest))
          throw new Error("当前存档被外部修改，恢复已停止，文件均已保留。");
        await data.directory(path.dirname(target));
        if (current) {
          // Preserve the file actually present at commit, including a late
          // external write. Exclusive installation never overwrites a new save.
          const retained = path.join(
            path.dirname(target),
            ".ironclad-before-restore-" + randomUUID() + ".hoi4",
          );
          await fs.rename(target, retained);
          const moved = await data.digestFile(retained);
          if (JSON.stringify(moved) !== JSON.stringify(current)) {
            try {
              await data.installExclusive(retained, target);
            } catch {}
            throw new Error("当前存档被外部修改，恢复已停止，文件均已保留。");
          }
        }
        await data.installExclusive(temporary, target);
        return record;
      }),
    resolveSave: (id) =>
      serial(false, async () => {
        const { record } = await load(id);
        await context(record);
        return savedFile(record);
      }),
  };
}
module.exports = {
  createCampaignService,
  campaignSaveName: saveName,
  parseSaveHeader,
  HEADER_BYTES,
};
