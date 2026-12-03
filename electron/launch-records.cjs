"use strict";

// Launch records (roadmap-3 contract 6.1): what the game was started with, so the
// launcher can say "since the last launch, these things changed" instead of guessing.
// Kept in its own file: the settings file holds what the user chose, this holds what
// actually happened.

const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const SCHEMA_VERSION = 1;
const MAX_RECORDS = 500;
const MAX_BYTES = 8 * 1024 * 1024; // 8 MiB
const PURPOSES = new Set(["play", "campaign", "triage"]);

async function atomicWrite(target, text) {
  const temporary = target + "." + randomUUID().slice(0, 8) + ".tmp";
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(temporary, text, "utf8");
  await fs.rename(temporary, target);
}

function normaliseRecord(input, now) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error("启动记录无效。");
  const purpose = PURPOSES.has(input.purpose) ? input.purpose : "play";
  return {
    schemaVersion: SCHEMA_VERSION,
    id: String(input.id || randomUUID()),
    purpose,
    campaignId: input.campaignId ?? null,
    triageId: input.triageId ?? null,
    triageRound: input.triageRound ?? null,
    instanceId: String(input.instanceId ?? ""),
    instanceName: String(input.instanceName ?? ""),
    gameVersion: String(input.gameVersion ?? ""),
    playsetId: String(input.playsetId ?? ""),
    playsetName: String(input.playsetName ?? ""),
    members: Array.isArray(input.members)
      ? input.members.map((member) => ({
          id: String(member.id),
          name: String(member.name ?? ""),
          source: ["local", "workshop", "pdx"].includes(member.source)
            ? member.source
            : "local",
          remoteId: member.remoteId ?? null,
          projectId: member.projectId ?? null,
          enabled: Boolean(member.enabled),
          stamp: member.stamp ?? null,
          updatedAt: Number.isFinite(member.updatedAt)
            ? member.updatedAt
            : null,
        }))
      : [],
    disabledDlcIds: Array.isArray(input.disabledDlcIds)
      ? [...input.disabledDlcIds]
      : null,
    dlcIds: Array.isArray(input.dlcIds) ? [...input.dlcIds] : [],
    gameOptions:
      input.gameOptions && typeof input.gameOptions === "object"
        ? { ...input.gameOptions }
        : {},
    launchMode: input.launchMode === "debug" ? "debug" : "normal",
    startedAt: String(input.startedAt || now()),
    exitedAt: input.exitedAt ?? null,
    exit: {
      status: ["running", "exited", "unknown"].includes(input.exit?.status)
        ? input.exit.status
        : "running",
      code: Number.isFinite(input.exit?.code) ? input.exit.code : null,
      crashed:
        typeof input.exit?.crashed === "boolean" ? input.exit.crashed : null,
    },
    performanceSessionId: input.performanceSessionId ?? null,
    note: input.note ?? null,
    gameDate: input.gameDate ?? null,
  };
}

// The file is evidence, not a cache: a corrupt one is renamed and kept, and the next
// launch starts from an empty list with a warning the status line can show.
function createLaunchRecords({
  storageDirectory,
  now = () => new Date().toISOString(),
} = {}) {
  if (!storageDirectory || typeof storageDirectory !== "string")
    throw new Error("启动记录目录无效。");
  const file = path.join(storageDirectory, "launch-records", "records.json");
  let loaded = false;
  let records = [];
  let warning = "";

  async function load() {
    if (loaded) return;
    loaded = true;
    let text;
    try {
      text = await fs.readFile(file, "utf8");
    } catch (error) {
      if (error.code === "ENOENT") return;
      warning = "无法读取启动记录，已从空记录开始。";
      return;
    }
    try {
      const parsed = JSON.parse(text.replace(/^\uFEFF/, ""));
      if (!parsed || parsed.schemaVersion !== SCHEMA_VERSION)
        throw new Error("版本不匹配");
      records = Array.isArray(parsed.records)
        ? parsed.records.map((item) => normaliseRecord(item, now))
        : [];
    } catch {
      records = [];
      const suffix = now().replace(/[:.]/g, "-");
      await fs
        .rename(file, path.join(path.dirname(file), "records.corrupt-" + suffix + ".json"))
        .catch(() => {});
      warning = "启动记录已损坏，原文件已保留，本轮从空记录开始。";
    }
  }

  async function save() {
    // Oldest first: everything that matters for "the last launch" is at the end.
    while (records.length > MAX_RECORDS) records.shift();
    let text = JSON.stringify({ schemaVersion: SCHEMA_VERSION, records }, null, 2);
    while (Buffer.byteLength(text) > MAX_BYTES && records.length > 1) {
      records.shift();
      text = JSON.stringify({ schemaVersion: SCHEMA_VERSION, records }, null, 2);
    }
    await atomicWrite(file, text + "\n");
  }

  return {
    warning: () => warning,
    file,
    async list({ playsetId, campaignId, limit = 50 } = {}) {
      await load();
      const size = Number.isFinite(limit)
        ? Math.max(1, Math.min(200, Math.trunc(limit)))
        : 50;
      return records
        .filter((item) => !playsetId || item.playsetId === playsetId)
        .filter((item) => !campaignId || item.campaignId === campaignId)
        .slice(-size)
        .reverse()
        .map((item) => ({ ...item }));
    },
    // The baseline for "since the last launch" (contract 6.2): same instance, same
    // playset, not a triage probe.
    async baseline({ instanceId, playsetId } = {}) {
      await load();
      for (let index = records.length - 1; index >= 0; index -= 1) {
        const item = records[index];
        if (item.purpose === "triage") continue;
        if (instanceId && item.instanceId !== instanceId) continue;
        if (playsetId && item.playsetId !== playsetId) continue;
        return { ...item };
      }
      return null;
    },
    async append(input) {
      await load();
      const record = normaliseRecord({ ...input, id: input?.id || randomUUID() }, now);
      records.push(record);
      await save();
      return { ...record };
    },
    async update(id, patch) {
      await load();
      const index = records.findIndex((item) => item.id === id);
      if (index < 0) return null;
      const next = normaliseRecord({ ...records[index], ...patch }, now);
      records[index] = next;
      await save();
      return { ...next };
    },
    // A record that still says "running" when the launcher starts again belongs to a
    // process nobody is watching any more.
    async settleRunning({ alive = () => false } = {}) {
      await load();
      let changed = 0;
      for (let index = 0; index < records.length; index += 1) {
        const record = records[index];
        if (record.exit.status !== "running" || alive(record)) continue;
        records[index] = normaliseRecord(
          { ...record, exit: { ...record.exit, status: "unknown" } },
          now,
        );
        changed += 1;
      }
      if (changed) await save();
      return changed;
    },
  };
}

module.exports = { createLaunchRecords, MAX_RECORDS, MAX_BYTES };
