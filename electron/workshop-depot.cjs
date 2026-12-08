"use strict";

// Pure helpers for downloading a HOI4 Workshop item straight from the Steam CDN
// (docs/mod-repository.md 5.2). Nothing here touches the network or Steam: the
// worker hands in bytes and keys, and these functions decide what may be written
// where. Every manifest is untrusted input.
const crypto = require("node:crypto");
const zlib = require("node:zlib");
// steam-user is pinned. Its manifest parser and its LZMA/ZIP decoders are reused;
// decryption and zstd are done here instead (see `symmetricDecrypt`).
const ContentManifest = require("steam-user/components/content_manifest.js");
const CdnCompression = require("steam-user/components/cdn_compression.js");

const APP_ID = 394360;
// App info for 394360 has `depots.workshopdepot = 394360` (measured 2026-12-07).
const WORKSHOP_DEPOT_ID = 394360;
const LIMITS = Object.freeze({
  files: 200000,
  bytes: 16 * 1024 ** 3,
  // Steam uses 1 MiB chunks; anything far above that is a corrupt manifest.
  chunkBytes: 64 * 1024 * 1024,
  pathBytes: 1024,
  segmentBytes: 255,
  batchItems: 200,
});
const FLAG_DIRECTORY = 64;
const FLAG_SYMLINK = 512;
const DEVICE_NAME =
  /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)(?:\..*)?$/i;

class DepotError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}
const problem = (message, code = "DEPOT_INVALID") =>
  new DepotError(message, code);

// A manifest path becomes a relative, forward-slash path that is safe to create
// on Windows, or null. Directory traversal, drive letters, device names, NTFS
// streams and names Windows would silently rewrite (trailing dot or space) are
// all refused rather than "fixed", so the copy on disk is exactly the upload.
function safeRelativePath(raw) {
  if (typeof raw !== "string" || !raw) return null;
  if (Buffer.byteLength(raw) > LIMITS.pathBytes || /[\0-\x1f\x7f]/.test(raw))
    return null;
  const normalized = raw.replace(/\\/g, "/").normalize("NFC");
  if (normalized.startsWith("/") || /^[a-zA-Z]:/.test(normalized)) return null;
  const segments = normalized.split("/");
  for (const segment of segments) {
    if (!segment || segment === "." || segment === "..") return null;
    if (/[<>:"|?*]/.test(segment)) return null;
    if (/[. ]$/.test(segment)) return null;
    if (DEVICE_NAME.test(segment)) return null;
    if (Buffer.byteLength(segment) > LIMITS.segmentBytes) return null;
  }
  return segments.join("/");
}

const sha1Hex = (value) =>
  typeof value === "string" && /^[a-f0-9]{40}$/i.test(value)
    ? value.toLowerCase()
    : null;
const count = (value) => {
  const number =
    typeof value === "number"
      ? value
      : typeof value === "string" && /^\d{1,20}$/.test(value)
        ? Number(value)
        : NaN;
  return Number.isSafeInteger(number) && number >= 0 ? number : null;
};

// Turns a parsed manifest into a write plan: directories to create, files with
// their chunks, and the unique chunks to fetch. Throws on anything that could
// write outside the target, collide on a case-insensitive file system, or leave
// holes in a file.
function planManifest(manifest, limits = {}) {
  const maxFiles = limits.files ?? LIMITS.files;
  const maxBytes = limits.bytes ?? LIMITS.bytes;
  if (!manifest || !Array.isArray(manifest.files))
    throw problem("工坊清单格式无效。");
  if (manifest.files.length > maxFiles)
    throw problem(`工坊物品的文件数超过上限（${maxFiles}）。`, "DEPOT_LIMIT");
  const seen = new Map();
  const directories = new Set();
  const files = [];
  const chunks = new Map();
  let totalBytes = 0;
  const claim = (relative, kind) => {
    const key = relative.toLowerCase();
    const previous = seen.get(key);
    if (previous && !(previous === "directory" && kind === "directory"))
      throw problem("工坊清单含有大小写冲突或重复的路径：" + relative);
    seen.set(key, kind);
  };
  for (const entry of manifest.files) {
    const relative = safeRelativePath(entry?.filename);
    if (!relative)
      throw problem(
        "工坊清单含有不安全的文件路径，已停止：" +
          String(entry?.filename ?? "").slice(0, 200),
        "DEPOT_UNSAFE_PATH",
      );
    const flags = Number(entry.flags) || 0;
    if (flags & FLAG_SYMLINK || entry.linktarget)
      throw problem(
        "工坊清单含有符号链接，已停止：" + relative,
        "DEPOT_UNSAFE_PATH",
      );
    const parts = relative.split("/");
    for (let i = 1; i < parts.length; i++) {
      const parent = parts.slice(0, i).join("/");
      claim(parent, "directory");
      directories.add(parent);
    }
    if (flags & FLAG_DIRECTORY) {
      claim(relative, "directory");
      directories.add(relative);
      continue;
    }
    claim(relative, "file");
    const size = count(entry.size);
    if (size === null) throw problem("工坊清单的文件大小无效：" + relative);
    totalBytes += size;
    if (totalBytes > maxBytes)
      throw problem(
        `工坊物品超过 ${Math.round(maxBytes / 1024 ** 3)} GiB 上限。`,
        "DEPOT_LIMIT",
      );
    const sha1 = sha1Hex(entry.sha_content);
    if (size > 0 && !sha1) throw problem("工坊清单缺少文件校验值：" + relative);
    const fileChunks = (Array.isArray(entry.chunks) ? entry.chunks : [])
      .map((chunk) => ({
        sha: sha1Hex(chunk?.sha),
        offset: count(chunk?.offset),
        size: count(chunk?.cb_original),
        compressed: count(chunk?.cb_compressed),
      }))
      .sort((a, b) => (a.offset ?? 0) - (b.offset ?? 0));
    let cursor = 0;
    for (const chunk of fileChunks) {
      if (
        !chunk.sha ||
        chunk.offset === null ||
        !chunk.size ||
        chunk.size > LIMITS.chunkBytes ||
        (chunk.compressed !== null && chunk.compressed > LIMITS.chunkBytes) ||
        chunk.offset !== cursor
      )
        throw problem("工坊清单的分块信息不完整：" + relative);
      cursor += chunk.size;
      const known = chunks.get(chunk.sha);
      if (known && known.size !== chunk.size)
        throw problem("工坊清单的分块信息互相矛盾：" + relative);
      if (!known)
        chunks.set(chunk.sha, {
          sha: chunk.sha,
          size: chunk.size,
          compressed: chunk.compressed ?? chunk.size,
          targets: [],
        });
      chunks
        .get(chunk.sha)
        .targets.push({ path: relative, offset: chunk.offset });
    }
    if (cursor !== size)
      throw problem("工坊清单的分块与文件大小不一致：" + relative);
    files.push({ path: relative, size, sha1, chunkCount: fileChunks.length });
  }
  for (const directory of directories)
    if (seen.get(directory.toLowerCase()) === "file")
      throw problem("工坊清单中同一路径既是文件又是目录：" + directory);
  return {
    directories: [...directories].sort((a, b) => a.length - b.length),
    files,
    chunks: [...chunks.values()],
    totalBytes,
    hasDescriptor: files.some((file) => file.path === "descriptor.mod"),
  };
}

// Steam's symmetric scheme: the IV is AES-256-ECB encrypted in the first block,
// the payload is AES-256-CBC with PKCS#7 padding. steam-crypto does the same with
// stream objects whose padding error arrives later as an unhandled 'error' event
// (measured 2026-12-07: a wrong key crashes the process). update()/final() throw
// synchronously instead, so a damaged chunk is just a failed chunk.
function symmetricDecrypt(input, key) {
  if (input.length < 32 || input.length % 16 !== 0)
    throw new Error("bad length");
  const ivDecipher = crypto.createDecipheriv("aes-256-ecb", key, null);
  ivDecipher.setAutoPadding(false);
  const iv = Buffer.concat([
    ivDecipher.update(input.subarray(0, 16)),
    ivDecipher.final(),
  ]);
  const decipher = crypto.createDecipheriv("aes-256-cbc", key, iv);
  return Buffer.concat([decipher.update(input.subarray(16)), decipher.final()]);
}

const VZIP_HEADER = "VZa";
const ZSTD_HEADER = "VSZa";

// Decompresses one CDN payload. The size the frame declares must match the
// manifest before any work is done; zstd uses Node's native decoder (steam-user's
// WASM path can leave a rejection unhandled), LZMA and ZIP use steam-user's.
async function decompress(data, expectedSize) {
  if (
    data.length >= 4 + 4 + 15 &&
    data.subarray(0, 4).toString("latin1") === ZSTD_HEADER
  ) {
    const end = data.length;
    if (data.subarray(end - 3).toString("latin1") !== "zsv")
      throw new Error("zstd footer");
    const crc = data.readUInt32LE(end - 15);
    const size = data.readUInt32LE(end - 11);
    if (expectedSize !== undefined && size !== expectedSize)
      throw new Error("zstd size");
    const plain = zlib.zstdDecompressSync(data.subarray(8, end - 15), {
      maxOutputLength: Math.max(1, size),
    });
    if (plain.length !== size || zlib.crc32(plain) >>> 0 !== crc)
      throw new Error("zstd check");
    return plain;
  }
  if (
    data.length >= 3 + 4 + 5 + 10 &&
    data.subarray(0, 3).toString("latin1") === VZIP_HEADER
  ) {
    if (data.subarray(data.length - 2).toString("latin1") !== "zv")
      throw new Error("vzip footer");
    const size = data.readUInt32LE(data.length - 6);
    if (expectedSize !== undefined && size !== expectedSize)
      throw new Error("vzip size");
  }
  return CdnCompression.unzip(data);
}

function withTimeout(promise, ms, message) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(problem(message, "DEPOT_TIMEOUT")), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

// CDN chunk: AES-256 (ECB-wrapped IV, then CBC) over a VZip/VSZa/PKZip payload.
async function decodeChunk(raw, key, expected) {
  if (!Buffer.isBuffer(raw) || !raw.length) throw problem("分块数据为空。");
  if (!Buffer.isBuffer(key) || key.length !== 32)
    throw problem("缺少有效的仓库解密密钥。");
  let compressed;
  try {
    compressed = symmetricDecrypt(raw, key);
  } catch {
    throw problem("分块解密失败。", "DEPOT_CHUNK_CORRUPT");
  }
  let plain;
  try {
    plain = await withTimeout(
      decompress(compressed, expected?.size),
      120000,
      "分块解压超时。",
    );
  } catch (error) {
    if (error?.code === "DEPOT_TIMEOUT") throw error;
    throw problem("分块解压失败。", "DEPOT_CHUNK_CORRUPT");
  }
  plain = Buffer.isBuffer(plain) ? plain : Buffer.from(plain);
  if (expected?.size !== undefined && plain.length !== expected.size)
    throw problem("分块大小与清单不一致。", "DEPOT_CHUNK_CORRUPT");
  if (
    expected?.sha &&
    crypto.createHash("sha1").update(plain).digest("hex") !== expected.sha
  )
    throw problem("分块校验失败。", "DEPOT_CHUNK_CORRUPT");
  return plain;
}

// The manifest itself comes PKZip-compressed; file names may be encrypted with
// the depot key.
async function decodeManifest(bytes, key) {
  if (!Buffer.isBuffer(bytes) || !bytes.length) throw problem("清单数据为空。");
  let raw;
  try {
    raw = await withTimeout(
      CdnCompression.unzip(bytes),
      120000,
      "清单解压超时。",
    );
  } catch (error) {
    if (error?.code === "DEPOT_TIMEOUT") throw error;
    throw problem("清单解压失败。");
  }
  let manifest;
  try {
    manifest = ContentManifest.parse(
      Buffer.isBuffer(raw) ? raw : Buffer.from(raw),
    );
  } catch {
    throw problem("清单解析失败。");
  }
  if (manifest.filenames_encrypted) {
    if (!Buffer.isBuffer(key) || key.length !== 32)
      throw problem("清单文件名已加密，但没有解密密钥。");
    // Same scheme as ContentManifest.decryptFilenames, with the synchronous decrypt.
    try {
      for (const file of manifest.files || []) {
        const plain = symmetricDecrypt(
          Buffer.from(String(file.filename), "base64"),
          key,
        );
        const end = plain.indexOf(0);
        file.filename = plain
          .subarray(0, end === -1 ? plain.length : end)
          .toString("utf8");
      }
      manifest.filenames_encrypted = false;
    } catch {
      throw problem("清单文件名解密失败。");
    }
  }
  return manifest;
}

// Accepts an item ID, a Workshop page link, a steam:// link, or several of them
// separated by whitespace or commas. Returns unique IDs in input order.
function parseItemReferences(input) {
  if (typeof input !== "string") return [];
  const ids = [];
  for (const token of input.split(/[\s,，、;；]+/).filter(Boolean)) {
    let id = null;
    if (/^\d{1,20}$/.test(token)) id = token;
    else {
      const match =
        token.match(/[?&]id=(\d{1,20})(?:\D|$)/i) ||
        token.match(/^steam:\/\/url\/CommunityFilePage\/(\d{1,20})\/?$/i) ||
        token.match(
          /^https?:\/\/steamcommunity\.com\/(?:sharedfiles|workshop)\/filedetails\/(\d{1,20})\/?$/i,
        );
      id = match?.[1] || null;
    }
    if (!id || /^0+$/.test(id)) continue;
    id = id.replace(/^0+/, "");
    if (!ids.includes(id)) ids.push(id);
    if (ids.length >= LIMITS.batchItems) break;
  }
  return ids;
}

// Download needs the manifest size plus a margin for staging and the file
// system; refuse up front instead of failing near the end.
function requiredSpace(totalBytes) {
  return Math.ceil(totalBytes * 1.1) + 64 * 1024 * 1024;
}

module.exports = {
  APP_ID,
  WORKSHOP_DEPOT_ID,
  LIMITS,
  DepotError,
  symmetricDecrypt,
  safeRelativePath,
  planManifest,
  decodeChunk,
  decodeManifest,
  parseItemReferences,
  requiredSpace,
};
