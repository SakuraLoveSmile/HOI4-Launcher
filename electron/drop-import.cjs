"use strict";

// Drop import (roadmap-3 contract 12). The renderer only ever sees structured data and
// a token: inspection never writes, and a commit re-checks the file so a swap during the
// confirmation dialog cannot smuggle something else in.

const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { unzip, PROJECT_LIMITS } = require("./mod-projects.cjs");
const { parsePlaysetDocument } = require("./playset-transfer.cjs");
const { parseSaveHeader } = require("./campaigns.cjs");

const JSON_BYTES = 2 * 1024 ** 2;
const SAVE_BYTES = 1024 ** 3;
const HEADER_BYTES = 64 * 1024;
const TOKEN_MS = 10 * 60 * 1000;
const MAX_PATH = 4096;

const reject = (message) => {
  const error = new Error(message);
  error.drop = true;
  return error;
};

const inside = (root, target) => {
  const relative = path.relative(root, target);
  return relative && !relative.startsWith("..") && !path.isAbsolute(relative);
};

async function inspectDirectory(root) {
  const descriptor = path.join(root, "descriptor.mod");
  let found = true;
  try {
    await fs.access(descriptor);
  } catch {
    found = false;
  }
  return { root, descriptor: found ? descriptor : null, nested: null };
}

// A ZIP may keep descriptor.mod inside one top-level folder; that folder is what the
// project service needs, so inspection has to look inside the entry names.
async function inspectZip(file) {
  const yauzl = require("yauzl");
  const zip = await yauzl.openPromise(file, {
    lazyEntries: true,
    autoClose: false,
    strictFileNames: true,
  });
  zip.on("error", () => {});
  let count = 0;
  const names = [];
  let unsafe = null;
  try {
    if (zip.entryCount > PROJECT_LIMITS.files)
      return { limitError: "压缩包超过大小或文件数限制" };
    for await (const entry of zip.eachEntry()) {
      count += 1;
      if (count > PROJECT_LIMITS.files)
        return { limitError: "压缩包超过大小或文件数限制" };
      const mode = entry.externalFileAttributes >>> 16;
      if (
        (mode & 0xf000) === 0xa000 ||
        (entry.generalPurposeBitFlag & 1) ||
        ![0, 8].includes(entry.compressionMethod)
      ) {
        unsafe = "压缩包包含链接、加密文件或不支持的条目";
        break;
      }
      const name = entry.fileName.replace(/\\/g, "/");
      if (!entry.fileName.endsWith("/")) names.push(name);
    }
  } finally {
    zip.close?.();
  }
  if (unsafe) return { unsafeError: unsafe };
  const rootFiles = names.filter((name) => !name.includes("/"));
  const top = names.length && !rootFiles.includes("descriptor.mod")
    ? names.map((name) => name.split("/")[0]).filter(Boolean)
    : [];
  const uniqueTop = [...new Set(top)];
  const descriptorAtRoot = rootFiles.includes("descriptor.mod");
  const nestedRoot =
    !descriptorAtRoot && uniqueTop.length === 1 &&
    names.includes(uniqueTop[0] + "/descriptor.mod")
      ? uniqueTop[0]
      : null;
  return {
    fileCount: count,
    descriptorAtRoot,
    nestedRoot,
    topDirectory: descriptorAtRoot ? "" : (nestedRoot || uniqueTop[0] || ""),
    names,
  };
}

function createDropImportService({
  storageDirectory,
  service,
  campaigns,
  projects,
  isGameRunning = async () => false,
  now = () => Date.now(),
} = {}) {
  let current = null;
  let undoable = null;

  const stagingRoot = path.join(path.resolve(storageDirectory), "drop-staging");

  async function readDescriptor(file) {
    const text = await fs.readFile(file, "utf8");
    const field = (key) => {
      const match = text.match(new RegExp('^\\s*' + key + '\\s*=\\s*"?([^"\\r\\n]*)"?', "m"));
      return match ? match[1].trim() : "";
    };
    const name = field("name");
    const version = field("version");
    const replacePaths = [];
    const replaceAll = text.matchAll(/^\s*replace_path\s*=\s*"([^"]+)"/gm);
    for (const match of replaceAll) replacePaths.push(match[1]);
    const references = [];
    // Entries may be quoted and contain spaces ("Not Installed"), so read the quoted
    // strings first and only fall back to bare words.
    for (const match of text.matchAll(/dependencies\s*=\s*\{([^}]*)\}/g)) {
      const quoted = [...match[1].matchAll(/"([^"]+)"/g)].map((item) => item[1]);
      if (quoted.length) {
        references.push(...quoted.map((item) => item.trim()));
        continue;
      }
      for (const entry of match[1].split(/\s+/))
        if (entry.trim()) references.push(entry.trim());
    }
    return { name, version, replacePaths, references };
  }

  async function libraryNames() {
    const state = await service.getState();
    const mods = state.mods || [];
    return {
      state,
      mods,
      byName: new Map(mods.map((mod) => [String(mod.name || "").toLowerCase(), mod])),
    };
  }

  async function inspectProject(target, file, isDirectory) {
    const { state, mods, byName } = await libraryNames();
    let descriptorFile = null;
    let nestedRoot = null;
    let fileCount = 0;
    let topDirectory = "";
    let limitError = null;
    let unsafeError = null;
    let descriptorAtRoot = false;
    if (isDirectory) {
      const info = await inspectDirectory(target);
      descriptorFile = info.descriptor;
      descriptorAtRoot = Boolean(info.descriptor);
    } else {
      const zip = await inspectZip(target);
      if (zip.limitError) limitError = zip.limitError;
      else if (zip.unsafeError) unsafeError = zip.unsafeError;
      else {
        fileCount = zip.fileCount;
        descriptorAtRoot = zip.descriptorAtRoot;
        nestedRoot = zip.nestedRoot;
        topDirectory = zip.topDirectory;
      }
    }
    let descriptor = { name: "", version: "", replacePaths: [], references: [] };
    if (descriptorAtRoot && isDirectory && descriptorFile)
      descriptor = await readDescriptor(descriptorFile);
    if (!limitError && !unsafeError && !descriptorAtRoot && !nestedRoot)
      limitError = "没有找到 descriptor.mod，不是 HOI4 模组";
    const references = descriptor.references.map((name) => ({
      name,
      inLibrary: byName.has(name.toLowerCase()),
    }));
    // Contract 12.2: the insertion point is the last declared reference that is a
    // member of the current playset, in declaration order.
    const playsets = state.settings?.playsets || [];
    const active =
      playsets.find((item) => item.id === state.settings?.activePlaysetId) ||
      playsets[0];
    const members = new Set([
      ...(active?.modOrder || []),
      ...(active?.modIds || []),
    ]);
    let insertAfter = null;
    for (const name of descriptor.references) {
      const known = byName.get(name.toLowerCase());
      if (known && members.has(known.id))
        insertAfter = { modId: known.id, name: known.name };
    }
    return {
      file,
      project: {
        descriptorFound: !limitError && !unsafeError,
        descriptorAtRoot,
        name: descriptor.name || "",
        supportedVersion: descriptor.version || "",
        gameVersion: state.game?.version || "",
        references,
        replacePaths: descriptor.replacePaths,
        fileCount,
        topDirectory,
        nestedRoot,
        insertAfter,
        limitError,
        unsafeError,
        insideDirectory: isDirectory,
      },
    };
  }

  async function inspectPlayset(target, file) {
    const text = await fs.readFile(target, "utf8");
    if (Buffer.byteLength(text, "utf8") > JSON_BYTES)
      return { error: "文件超过 2 MB，不是能识别的播放集文件" };
    let document = null;
    let format = null;
    try {
      const parsed = JSON.parse(text.replace(/^\uFEFF/, ""));
      if (parsed?.document) {
        document = parsed.document;
        format = "ironclad";
      } else if (parsed?.game === "hoi4") {
        document = parsed;
        format = "ironclad";
      } else if (Array.isArray(parsed?.mods)) {
        document = parsed;
        format = "official";
      }
    } catch {
      document = null;
    }
    if (!document) return { error: "不是能识别的播放集文件" };
    const { state, byName } = await libraryNames();
    const members = Array.isArray(document.mods) ? document.mods : [];
    const installed = [];
    const missing = [];
    let pdx = 0;
    for (const entry of members) {
      const name = entry.displayName || entry.name || "";
      if (entry.pdxId || entry.source === "pdx") pdx += 1;
      const known = byName.get(String(name).toLowerCase());
      if (known) installed.push(name);
      else missing.push({ name });
    }
    return {
      file,
      playset: {
        format,
        name: document.name || path.basename(target, ".json"),
        mods: { total: members.length, installed: installed.length, missing },
        pdx,
        dlc: { required: 0, missing: [] },
      },
      raw: text,
    };
  }

  async function availableSaveTarget(directory, filename) {
    const extension = path.extname(filename);
    const stem = path.basename(filename, extension);
    let candidate = path.join(directory, path.basename(filename));
    let index = 1;
    while (await fs.stat(candidate).then(() => true, () => false)) {
      candidate = path.join(directory, stem + "_" + index + extension);
      index += 1;
    }
    return candidate;
  }

  async function inspectSave(target, file, userData) {
    const stat = await fs.stat(target);
    if (stat.size > SAVE_BYTES) return { error: "存档超过 1 GB" };
    const handle = await fs.open(target, "r");
    let header = null;
    try {
      const buffer = Buffer.alloc(Math.min(HEADER_BYTES, stat.size));
      await handle.read(buffer, 0, buffer.length, 0);
      header = parseSaveHeader(buffer.toString("utf8"));
    } catch {
      header = null;
    } finally {
      await handle.close();
    }
    const saveGames = path.join(userData, "save games");
    const insideSaveGames = path.resolve(path.dirname(target)) === path.resolve(saveGames);
    const known = await campaigns.list();
    const existing = (known.campaigns || []).find(
      (item) => path.resolve(path.join(saveGames, item.filename)) === path.resolve(target),
    );
    let renamedTo = null;
    if (!insideSaveGames) {
      const copy = await availableSaveTarget(saveGames, path.basename(target));
      if (path.basename(copy) !== path.basename(target))
        renamedTo = path.basename(copy);
    }
    return {
      file,
      save: {
        header,
        insideSaveGames,
        renamedTo,
        existingCampaign: existing ? { id: existing.id, name: existing.name } : null,
        saveGames,
      },
    };
  }

  async function inspect(input) {
    if (typeof input !== "string" || !input || input.length > MAX_PATH || input.includes("\0"))
      throw reject("不能导入这种文件。");
    if (!path.isAbsolute(input)) throw reject("不能导入这种文件。");
    const stat = await fs.lstat(input);
    if (stat.isSymbolicLink()) throw reject("不能导入这种文件。");
    const isDirectory = stat.isDirectory();
    const extension = isDirectory ? "" : path.extname(input).toLowerCase();
    if (!isDirectory && ![".zip", ".json", ".hoi4"].includes(extension))
      throw reject("不能导入这种文件。");
    const state = await service.getState();
    const userData = state.paths?.userData;
    const file = {
      name: path.basename(input),
      size: isDirectory ? 0 : stat.size,
      isDirectory,
    };
    const base = {
      file,
      path: input,
      stat: { size: stat.size, mtimeMs: stat.mtimeMs, ino: stat.ino },
    };
    // A folder's own mtime does not change when a file inside it is edited, so the
    // descriptor's stat is part of the fingerprint.
    if (isDirectory) {
      const descriptor = await fs
        .stat(path.join(input, "descriptor.mod"))
        .catch(() => null);
      if (descriptor)
        base.extraStat = {
          size: descriptor.size,
          mtimeMs: descriptor.mtimeMs,
          ino: descriptor.ino,
        };
    }
    if (isDirectory || extension === ".zip") {
      const result = await inspectProject(input, file, isDirectory);
      return finish({ ...base, kind: "project", ...result });
    }
    if (extension === ".json") {
      const result = await inspectPlayset(input, file);
      if (result.error) throw reject(result.error);
      return finish({ ...base, kind: "playset", ...result });
    }
    const result = await inspectSave(input, file, userData);
    if (result.error) throw reject(result.error);
    return finish({ ...base, kind: "save", ...result });
  }

  function finish(info) {
    current = {
      ...info,
      token: randomUUID(),
      expiresAt: now() + TOKEN_MS,
    };
    undoable = null;
    return {
      token: current.token,
      kind: current.kind,
      file: current.file,
      ...(current.kind === "project" ? { project: current.project } : {}),
      ...(current.kind === "playset" ? { playset: current.playset } : {}),
      ...(current.kind === "save" ? { save: current.save } : {}),
    };
  }

  async function checkToken(token) {
    if (!current || current.token !== token) throw reject("这次识别已经失效，请重新拖入。");
    if (now() > current.expiresAt) {
      current = null;
      throw reject("这次识别已经失效，请重新拖入。");
    }
    const stat = await fs.lstat(current.path);
    const same = (left, right) =>
      Boolean(left) &&
      Boolean(right) &&
      left.size === right.size &&
      left.mtimeMs === right.mtimeMs &&
      left.ino === right.ino;
    const changed =
      !same(stat, current.stat) ||
      (current.extraStat &&
        !same(
          await fs.stat(path.join(current.path, "descriptor.mod")).catch(() => null),
          current.extraStat,
        ));
    if (changed) throw reject("文件在确认期间发生变化，请重新拖入。");
  }

  async function commit({ token, name, options = {} } = {}) {
    await checkToken(token);
    const info = current;
    current = null;
    if (await isGameRunning()) {
      if (info.kind !== "playset") throw reject("请先退出游戏，再导入。");
    }
    if (info.kind === "project") {
      let source = info.path;
      let staging = null;
      if (!info.project.insideDirectory) {
        if (info.project.limitError || info.project.unsafeError)
          throw reject(info.project.unsafeError || info.project.limitError);
        staging = path.join(stagingRoot, randomUUID());
        await unzip(info.path, staging);
        const root = info.project.nestedRoot || "";
        source = root ? path.join(staging, ...root.split("/")) : staging;
      }
      const created = await projects.create({
        name: String(name || info.project.name || path.basename(info.path)).slice(0, 128),
        sourcePath: source,
        upstreamRef: null,
        baselineKnown: false,
      });
      if (staging) await fs.rm(staging, { recursive: true, force: true });
      const record = {
        kind: "project",
        projectId: created.project?.id || created.id,
        modId: created.modId || null,
      };
      undoable = { ...record, undoToken: randomUUID(), expiresAt: now() + TOKEN_MS };
      return { ...record, undoToken: undoable.undoToken };
    }
    if (info.kind === "playset") {
      const state = await service.importPlayset(info.raw);
      const created = (state.settings.playsets || []).at(-1);
      if (name && created && name !== created.name)
        await service.saveSettings?.({
          playsets: state.settings.playsets.map((item) =>
            item.id === created.id ? { ...item, name: String(name).slice(0, 128) } : item,
          ),
        });
      undoable = {
        kind: "playset",
        playsetId: created?.id || null,
        undoToken: randomUUID(),
        expiresAt: now() + TOKEN_MS,
      };
      return { kind: "playset", playsetId: undoable.playsetId, undoToken: undoable.undoToken };
    }
    // save: copy into save games when needed, then bind it (contract 7.1).
    let target = info.path;
    let copied = false;
    if (!info.save.insideSaveGames) {
      await fs.mkdir(info.save.saveGames, { recursive: true });
      target = await availableSaveTarget(
        info.save.saveGames,
        path.basename(info.path),
      );
      await fs.copyFile(info.path, target);
      copied = true;
    }
    const record = await campaigns.bind({
      savePath: target,
      name: String(name || info.file.name).slice(0, 128),
      notes: "",
    });
    undoable = {
      kind: "save",
      campaignId: record?.id || null,
      copiedSave: copied ? target : null,
      copiedStat: copied ? await fs.stat(target) : null,
      undoToken: randomUUID(),
      expiresAt: now() + TOKEN_MS,
    };
    return {
      kind: "save",
      campaignId: undoable.campaignId,
      copiedSave: undoable.copiedSave,
      undoToken: undoable.undoToken,
    };
  }

  async function undo(token) {
    if (!undoable || undoable.undoToken !== token || now() > undoable.expiresAt)
      throw reject("这次撤销已经失效。");
    const record = undoable;
    undoable = null;
    if (record.kind === "project") await projects.remove(record.projectId);
    else if (record.kind === "playset") {
      if (record.playsetId) await service.deletePlayset?.(record.playsetId);
    } else if (record.kind === "save") {
      if (record.campaignId) await campaigns.remove(record.campaignId);
      if (record.copiedSave) {
        const stat = await fs.stat(record.copiedSave).catch(() => null);
        if (stat && stat.size === record.copiedStat.size && stat.mtimeMs === record.copiedStat.mtimeMs)
          await fs.rm(record.copiedSave, { force: true });
      }
    }
    return { ok: true };
  }

  return { inspect, commit, undo };
}

module.exports = { createDropImportService };
