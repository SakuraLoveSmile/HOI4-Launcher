"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { parseDescriptor } = require("./mod-authoring.cjs");
const { diagnosticError } = require("./diagnostic-message.cjs");

const MAX_DESCRIPTOR_BYTES = 1024 * 1024;
const TRASH_DIRECTORY = "ironclad-mod-trash";
const locks = new Map();
const messages = {
  local: "仅支持移除用户目录内独立安装的本地模组。",
  location: "模组文件位置无效或超出了当前用户目录。",
  link: "模组路径包含链接、目录联接或重定向，无法安全移除。",
  shared: "此模组与其他模组共用内容目录，无法安全移除。",
  changed: "模组文件在操作过程中发生变化，请刷新后重试。",
};
const object = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const canonical = (value) => path.resolve(value).toLowerCase();
const samePath = (a, b) => canonical(a) === canonical(b);
const sameIdentity = (a, b) =>
  !!(
    a &&
    b &&
    a.dev === b.dev &&
    a.ino === b.ino &&
    a.birthtimeMs === b.birthtimeMs
  );
const unchanged = (a, b) =>
  sameIdentity(a, b) &&
  (a.isDirectory() || (a.size === b.size && a.mtimeMs === b.mtimeMs));
function inside(root, target) {
  const relative = path.relative(canonical(root), canonical(target));
  return (
    !!relative &&
    relative !== ".." &&
    !relative.startsWith(".." + path.sep) &&
    !path.isAbsolute(relative)
  );
}
const overlaps = (a, b) => samePath(a, b) || inside(a, b) || inside(b, a);

function absolute(value) {
  if (
    typeof value !== "string" ||
    !value ||
    !path.isAbsolute(value) ||
    /[\0-\x1f\x7f]/.test(value)
  )
    throw new Error(messages.location);
  const resolved = path.resolve(value);
  if (
    resolved
      .slice(path.parse(resolved).root.length)
      .split(path.sep)
      .some((part) => /[<>:"|?*]|[. ]$/.test(part))
  )
    throw new Error(messages.location);
  return resolved;
}

async function optional(io, target) {
  try {
    return await io.lstat(target);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

async function chain(io, directory) {
  const root = path.parse(directory).root;
  const entries = [];
  let current = root;
  for (const part of directory
    .slice(root.length)
    .split(path.sep)
    .filter(Boolean)) {
    current = path.join(current, part);
    const stat = await io.lstat(current);
    if (
      !stat.isDirectory() ||
      stat.isSymbolicLink() ||
      !samePath(await io.realpath(current), current)
    )
      throw new Error(messages.link);
    entries.push({ path: current, identity: stat });
  }
  return entries;
}

// Folders outside the user directory whose content the trash may put back: the
// mod repository (docs/mod-repository.md 6.1), where projects can live.
function extraRoots(roots) {
  if (!Array.isArray(roots)) return [];
  const result = [];
  for (const value of roots.slice(0, 50)) {
    try {
      const root = absolute(value);
      if (path.parse(root).root !== root) result.push(root);
    } catch {}
  }
  return result;
}

// What a tree holds, by relative path and size, for comparing a copy.
async function treeListing(io, target) {
  const stat = await io.lstat(target);
  if (!stat.isDirectory()) return [["", stat.isFile() ? stat.size : "other"]];
  const result = [];
  const walk = async (directory, prefix) => {
    const entries = (await io.readdir(directory, { withFileTypes: true })).sort(
      (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
    );
    for (const entry of entries) {
      const filename = path.join(directory, entry.name);
      const name = prefix + entry.name;
      if (entry.isDirectory()) {
        result.push([name, "directory"]);
        await walk(filename, name + "/");
      } else
        result.push([
          name,
          entry.isFile() ? (await io.lstat(filename)).size : "other",
        ]);
    }
  };
  await walk(target, "");
  return result;
}

// Puts a trash entry back. Across drives (EXDEV) it copies, compares the two trees
// and only then deletes the trash copy; a mismatch leaves the trash as it was.
async function moveBack(io, source, destination) {
  try {
    await io.rename(source, destination);
    return;
  } catch (error) {
    if (error?.code !== "EXDEV") throw error;
  }
  await io.cp(source, destination, {
    recursive: true,
    errorOnExist: true,
    force: false,
    preserveTimestamps: true,
  });
  const [before, after] = await Promise.all([
    treeListing(io, source),
    treeListing(io, destination),
  ]);
  if (JSON.stringify(before) !== JSON.stringify(after)) {
    await io.rm(destination, { recursive: true, force: true }).catch(() => {});
    throw new Error("跨盘恢复时复制结果不一致，回收项保持原样。");
  }
  await io.rm(source, { recursive: true, force: true });
}

async function anchors(io, entries) {
  for (const entry of entries) {
    const current = await io.lstat(entry.path);
    if (
      !current.isDirectory() ||
      current.isSymbolicLink() ||
      !sameIdentity(entry.identity, current) ||
      !samePath(await io.realpath(entry.path), entry.path)
    )
      throw new Error(messages.changed);
  }
}

async function descriptor(io, filename) {
  const before = await io.lstat(filename);
  if (
    !before.isFile() ||
    before.isSymbolicLink() ||
    before.size > MAX_DESCRIPTOR_BYTES
  )
    throw new Error(messages.local);
  const handle = await io.open(filename, "r");
  try {
    if (!sameIdentity(before, await handle.stat()))
      throw new Error(messages.changed);
    const bytes = await handle.readFile();
    if (
      bytes.length > MAX_DESCRIPTOR_BYTES ||
      !unchanged(before, await io.lstat(filename))
    )
      throw new Error(messages.changed);
    const fields = parseDescriptor(
      bytes.toString("utf8").replace(/^\uFEFF/, ""),
    );
    const get = (key) => fields.findLast((item) => item.key === key)?.value;
    const pathValue = get("path");
    const selected = pathValue || get("archive");
    if (typeof selected !== "string" || !selected || /[\0-\x1f]/.test(selected))
      throw new Error(messages.location);
    return { rawPath: selected, archive: !pathValue, identity: before };
  } finally {
    await handle.close();
  }
}

async function validate(
  { userData, mod, mods },
  io,
  readRegistrations = false,
) {
  if (
    !object(mod) ||
    mod.source !== "local" ||
    mod.projectId ||
    mod.available === false
  )
    throw new Error(messages.local);
  const root = absolute(userData),
    modRoot = path.join(root, "mod");
  const registration = absolute(mod.localDescriptor || mod.descriptorPath);
  const content = absolute(mod.contentPath);
  if (
    !samePath(path.dirname(registration), modRoot) ||
    path.extname(registration).toLowerCase() !== ".mod" ||
    !inside(root, registration) ||
    !inside(modRoot, content) ||
    overlaps(registration, content)
  )
    throw new Error(messages.location);
  const ancestry = [
    ...(await chain(io, modRoot)),
    ...(await chain(io, path.dirname(content))),
  ];
  const existingTrash = await optional(io, path.join(root, TRASH_DIRECTORY));
  if (existingTrash) await chain(io, path.join(root, TRASH_DIRECTORY));
  const selected = await descriptor(io, registration);
  if (!samePath(path.resolve(root, selected.rawPath), content))
    throw new Error(messages.changed);
  const contentStat = await io.lstat(content);
  if (
    contentStat.isSymbolicLink() ||
    (!contentStat.isDirectory() && !contentStat.isFile()) ||
    !samePath(await io.realpath(content), content)
  )
    throw new Error(messages.link);
  if (selected.archive !== contentStat.isFile())
    throw new Error(messages.local);
  if (mods !== undefined && !Array.isArray(mods))
    throw new Error(messages.local);
  const references = mods ? [...mods] : [];
  // The renderer catalog deduplicates remote IDs and may omit registrations.
  // Actual removal must also inspect every on-disk descriptor before moving
  // content; the catalog alone is sufficient only for a capability preview.
  if (mods === undefined || readRegistrations) {
    for (const entry of await io.readdir(modRoot, { withFileTypes: true })) {
      if (path.extname(entry.name).toLowerCase() !== ".mod") continue;
      const otherRegistration = path.join(modRoot, entry.name);
      if (samePath(otherRegistration, registration)) continue;
      const other = await descriptor(io, otherRegistration);
      references.push({
        descriptorPath: otherRegistration,
        contentPath: path.resolve(root, other.rawPath),
      });
    }
  }
  for (const other of references) {
    if (!object(other) || other === mod) continue;
    const otherRegistration = other.localDescriptor || other.descriptorPath;
    if (
      typeof otherRegistration === "string" &&
      path.isAbsolute(otherRegistration) &&
      samePath(otherRegistration, registration)
    )
      continue;
    if (
      typeof other.contentPath === "string" &&
      other.contentPath &&
      overlaps(content, absolute(other.contentPath))
    )
      throw new Error(messages.shared);
  }
  await anchors(io, ancestry);
  return {
    root,
    modRoot,
    ancestry,
    sourceAncestry: [...ancestry],
    entries: [
      {
        originalPath: content,
        backupName: contentStat.isDirectory() ? "content" : "archive.zip",
        identity: contentStat,
      },
      {
        originalPath: registration,
        backupName: "registration.mod",
        identity: selected.identity,
      },
    ],
  };
}

async function canRemoveLocalMod(input = {}) {
  try {
    await validate(input, { ...fs, ...input.fileOps });
    return true;
  } catch {
    return false;
  }
}

// Round 36: deleting a local mod moves its content + descriptor into
// `ironclad-mod-trash/<uuid>`, and that was the end of it — the toast said "模组删除
// 操作已完成", no path was shown anywhere, and nothing could list or reclaim the space.
// A real 12 MB mod left 12 MB behind per delete; five deletes left five copies. The
// manifest already records every original path, so both a listing and an undo are
// cheap to offer.
const MAX_TRASH_ENTRIES = 500;

async function listTrash({ userData, roots = [], fileOps } = {}) {
  const io = { ...fs, ...fileOps };
  const root = absolute(userData);
  const allowed = [root, ...extraRoots(roots)];
  const trash = path.join(root, TRASH_DIRECTORY);
  const stat = await optional(io, trash);
  if (!stat || !stat.isDirectory()) return [];
  const items = [];
  for (const entry of (await io.readdir(trash, { withFileTypes: true })).slice(
    0,
    MAX_TRASH_ENTRIES,
  )) {
    if (!entry.isDirectory() || /^\./.test(entry.name)) continue;
    const directory = path.join(trash, entry.name);
    try {
      const manifest = JSON.parse(
        await io.readFile(path.join(directory, "manifest.json"), "utf8"),
      );
      if (
        !object(manifest) ||
        manifest.operation !== "remove-local-mod" ||
        !Array.isArray(manifest.entries) ||
        !manifest.entries.length
      )
        throw new Error();
      // Only offer an undo when every recorded original path is still inside the
      // user directory (or the mod repository) and free.
      const targets = [];
      for (const item of manifest.entries) {
        if (
          !object(item) ||
          typeof item.originalPath !== "string" ||
          typeof item.backupName !== "string" ||
          !allowed.some((base) => inside(base, item.originalPath)) ||
          !inside(directory, path.join(directory, item.backupName))
        )
          throw new Error();
        if (await optional(io, item.originalPath)) throw new Error();
        if (!(await optional(io, path.join(directory, item.backupName))))
          throw new Error();
        targets.push({
          originalPath: item.originalPath,
          backupPath: path.join(directory, item.backupName),
        });
      }
      items.push({
        id: entry.name,
        createdAt:
          typeof manifest.createdAt === "string" ? manifest.createdAt : "",
        modId: typeof manifest.modId === "string" ? manifest.modId : null,
        modName: typeof manifest.modName === "string" ? manifest.modName : null,
        locations: targets.map((target) =>
          inside(root, target.originalPath)
            ? path.relative(root, target.originalPath).replace(/\\/g, "/")
            : target.originalPath,
        ),
        restorable: true,
      });
    } catch {
      // A directory this code cannot interpret is reported, not silently ignored:
      // it still occupies space and the user should be able to see it.
      items.push({
        id: entry.name,
        createdAt: "",
        modId: null,
        modName: null,
        locations: [],
        restorable: false,
      });
    }
  }
  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function restoreTrash({ userData, id, roots = [], fileOps } = {}) {
  const io = { ...fs, ...fileOps };
  const root = absolute(userData);
  const allowed = [root, ...extraRoots(roots)];
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id))
    throw new Error("回收项标识无效。");
  const trash = path.join(root, TRASH_DIRECTORY);
  await chain(io, trash);
  await chain(io, path.join(trash, id));
  const directory = path.join(trash, id);
  // A directory without a readable manifest is not something this code created.
  // Read it defensively: a raw ENOENT/JSON error would reach the user as-is.
  let manifest;
  try {
    manifest = JSON.parse(
      await io.readFile(path.join(directory, "manifest.json"), "utf8"),
    );
  } catch {
    throw new Error("回收项信息无效，未恢复任何文件。");
  }
  if (
    !object(manifest) ||
    manifest.operation !== "remove-local-mod" ||
    !Array.isArray(manifest.entries)
  )
    throw new Error("回收项信息无效，未恢复任何文件。");
  // Validate every target before touching anything, so a partial restore is not
  // possible when one of them is occupied.
  const plan = [];
  for (const item of manifest.entries) {
    if (
      !object(item) ||
      typeof item.originalPath !== "string" ||
      typeof item.backupName !== "string" ||
      !allowed.some((base) => inside(base, item.originalPath)) ||
      !inside(directory, path.join(directory, item.backupName))
    )
      throw new Error("回收项位置无效，未恢复任何文件。");
    if (await optional(io, item.originalPath))
      throw new Error("原位置已有同名文件，未恢复任何文件。请先移走它。");
    if (!(await optional(io, path.join(directory, item.backupName))))
      throw new Error("回收项缺少内容文件，未恢复任何文件。");
    plan.push(item);
  }
  const restored = [];
  for (const item of plan) {
    await io.mkdir(path.dirname(item.originalPath), { recursive: true });
    await moveBack(io, path.join(directory, item.backupName), item.originalPath);
    restored.push(item.originalPath);
  }
  // The directory now holds only the manifest; remove it so the listing stays honest.
  await io.rm(directory, { recursive: true, force: true }).catch(() => {});
  return { id, restored };
}

async function deleteTrash({ userData, id, fileOps } = {}) {
  const io = { ...fs, ...fileOps };
  const root = absolute(userData);
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id))
    throw new Error("回收项标识无效。");
  const trash = path.join(root, TRASH_DIRECTORY);
  await chain(io, trash);
  await chain(io, path.join(trash, id));
  const directory = path.join(trash, id);
  await io.rm(directory, { recursive: true, force: true });
  return { id, deleted: true };
}

async function removeLocalMod(input = {}) {
  const root = absolute(input.userData);
  if (input.commit !== undefined && typeof input.commit !== "function")
    throw new Error(messages.local);
  const previous = locks.get(canonical(root)) || Promise.resolve();
  const operation = previous.catch(() => {}).then(() => remove(input));
  locks.set(canonical(root), operation);
  operation
    .finally(() => {
      if (locks.get(canonical(root)) === operation)
        locks.delete(canonical(root));
    })
    .catch(() => {});
  return operation;
}

async function remove(input) {
  const io = { ...fs, ...input.fileOps };
  const ctx = await validate(input, io, true);
  const trash = path.join(ctx.root, TRASH_DIRECTORY);
  const backupDirectory = path.join(trash, randomUUID());
  let backupIdentity;
  try {
    await anchors(io, ctx.ancestry);
    try {
      await io.mkdir(trash);
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
    ctx.ancestry.push(...(await chain(io, trash)));
    // mkdir has no recursive/existing-directory fallback: this UUID must be new.
    await io.mkdir(backupDirectory);
    backupIdentity = await io.lstat(backupDirectory);
    ctx.ancestry.push(...(await chain(io, backupDirectory)));
    if (!sameIdentity(backupIdentity, await io.lstat(backupDirectory)))
      throw new Error(messages.changed);
    const manifest = path.join(backupDirectory, "manifest.json");
    const handle = await io.open(manifest, "wx");
    try {
      const manifestIdentity = await handle.stat();
      await handle.writeFile(
        JSON.stringify(
          {
            schemaVersion: 1,
            operation: "remove-local-mod",
            createdAt: new Date().toISOString(),
            modId: typeof input.mod.id === "string" ? input.mod.id : null,
            modName: typeof input.mod.name === "string" ? input.mod.name : null,
            userData: ctx.root,
            entries: ctx.entries.map(({ originalPath, backupName }) => ({
              originalPath,
              backupName,
            })),
          },
          null,
          2,
        ),
      );
      await handle.sync();
      const written = await io.lstat(manifest);
      if (
        !written.isFile() ||
        written.isSymbolicLink() ||
        !sameIdentity(manifestIdentity, written)
      )
        throw new Error(messages.changed);
    } finally {
      await handle.close();
    }
    for (const entry of ctx.entries) {
      await anchors(io, ctx.ancestry);
      const current = await io.lstat(entry.originalPath);
      if (current.isSymbolicLink() || !unchanged(entry.identity, current))
        throw new Error(messages.changed);
      const destination = path.join(backupDirectory, entry.backupName);
      if (await optional(io, destination)) throw new Error(messages.changed);
      await io.rename(entry.originalPath, destination);
      if (!sameIdentity(entry.identity, await io.lstat(destination)))
        throw new Error(messages.changed);
    }
    await anchors(
      io,
      ctx.ancestry.filter(
        (entry) =>
          !ctx.entries.some((target) =>
            samePath(target.originalPath, entry.path),
          ),
      ),
    );
    if (input.commit) await input.commit({ backupDirectory });
    // The settings transaction has committed; no fallible IO follows it.
    return { backupDirectory };
  } catch (error) {
    let restored = true;
    for (const entry of [...ctx.entries].reverse()) {
      try {
        // Never overwrite concurrent replacements or follow redirected ancestors.
        await anchors(io, ctx.sourceAncestry);
        await chain(io, path.dirname(entry.originalPath));
        const original = await optional(io, entry.originalPath);
        const backup = await optional(
          io,
          path.join(backupDirectory, entry.backupName),
        );
        if (original) {
          if (!unchanged(entry.identity, original) || backup) restored = false;
          continue;
        }
        if (
          !backupIdentity ||
          !backup ||
          !sameIdentity(entry.identity, backup)
        ) {
          restored = false;
          continue;
        }
        await chain(io, backupDirectory);
        if (!sameIdentity(backupIdentity, await io.lstat(backupDirectory))) {
          restored = false;
          continue;
        }
        await io.rename(
          path.join(backupDirectory, entry.backupName),
          entry.originalPath,
        );
        if (!sameIdentity(entry.identity, await io.lstat(entry.originalPath)))
          restored = false;
      } catch {
        restored = false;
      }
    }
    if (!restored)
      throw diagnosticError(
        "本地模组回收失败，部分文件保留在回收目录，请检查：{0}",
        [backupDirectory],
      );
    const failure = new Error("本地模组回收失败，已恢复原文件。", {
      cause: error,
    });
    throw failure;
  }
}

module.exports = {
  canRemoveLocalMod,
  removeLocalMod,
  listTrash,
  restoreTrash,
  deleteTrash,
  TRASH_DIRECTORY,
};
