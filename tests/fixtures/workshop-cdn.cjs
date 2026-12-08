"use strict";

// Builds real Steam depot manifests and CDN chunks (PKZip, AES with the depot key)
// with the same libraries steam-user parses them with, so the download tests run
// the production decoding path against a fake CDN.
const crypto = require("node:crypto");
const path = require("node:path");
const zlib = require("node:zlib");

const steamUserBase = path.dirname(require.resolve("steam-user/package.json"));
const fromSteamUser = (name) =>
  require(require.resolve(name, { paths: [steamUserBase] }));
const SteamCrypto = fromSteamUser("@doctormckay/steam-crypto");
const AdmZip = fromSteamUser("adm-zip");
const LZMA = fromSteamUser("lzma");
const Schema = require("steam-user/protobufs/generated/_load.js");

const PAYLOAD_MAGIC = 0x71f617d0;
const METADATA_MAGIC = 0x1f4812be;
const END_MAGIC = 0x32c415ab;

const sha1 = (data) => crypto.createHash("sha1").update(data).digest();
const u32 = (value) => {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32LE(value >>> 0);
  return buffer;
};

function zip(data) {
  const archive = new AdmZip();
  archive.addFile("z", data);
  return archive.toBuffer();
}

// Valve's zstd frame: "VSZa", 4 ignored bytes, the zstd frame, then CRC-32 and
// size of the plain data, 4 zero bytes and "zsv".
function vsza(plain, { size = plain.length } = {}) {
  const footer = Buffer.alloc(15);
  footer.writeUInt32LE(zlib.crc32(plain) >>> 0, 0);
  footer.writeUInt32LE(size, 4);
  footer.write("zsv", 12, "latin1");
  return Buffer.concat([
    Buffer.from("VSZa"),
    Buffer.alloc(4),
    zlib.zstdCompressSync(plain),
    footer,
  ]);
}

// Valve's LZMA frame: "VZa", 4 ignored bytes, 5 LZMA property bytes, the stream,
// then CRC-32 and size of the plain data and "zv".
async function vzip(plain) {
  const alone = Buffer.from(
    await new Promise((resolve, reject) =>
      LZMA.compress(plain, 1, (result, error) =>
        error ? reject(error) : resolve(result),
      ),
    ),
  );
  const footer = Buffer.alloc(10);
  footer.writeUInt32LE(zlib.crc32(plain) >>> 0, 0);
  footer.writeUInt32LE(plain.length, 4);
  footer.write("zv", 8, "latin1");
  // LZMA-alone output starts with 5 property bytes and an 8-byte size.
  return Buffer.concat([
    Buffer.from("VZa"),
    Buffer.alloc(4),
    alone.subarray(0, 5),
    alone.subarray(13),
    footer,
  ]);
}

function encryptChunk(plain, key, format = "zip") {
  return SteamCrypto.symmetricEncrypt(
    format === "zstd" ? vsza(plain) : zip(plain),
    key,
  );
}

// entries: { path, data } files, { path, directory: true }, or raw extras through
// `flags` / `linktarget`. Returns the zipped manifest and the encrypted chunks.
function buildDepot(
  entries,
  {
    key = crypto.randomBytes(32),
    chunkSize = 64 * 1024,
    encryptNames = false,
    format = "zip",
  } = {},
) {
  const chunks = new Map();
  const mappings = [];
  const name = (text) =>
    encryptNames
      ? SteamCrypto.symmetricEncrypt(
          Buffer.concat([Buffer.from(text), Buffer.alloc(1)]),
          key,
        ).toString("base64")
      : text;
  for (const entry of entries) {
    if (entry.directory) {
      mappings.push({
        filename: name(entry.path),
        size: 0,
        flags: 64,
        chunks: [],
      });
      continue;
    }
    const data = entry.data;
    const list = [];
    for (let offset = 0; offset < data.length; offset += chunkSize) {
      const part = data.subarray(offset, offset + chunkSize);
      const sha = sha1(part);
      const encrypted = encryptChunk(part, key, format);
      chunks.set(sha.toString("hex"), encrypted);
      list.push({
        sha,
        crc: 0,
        offset,
        cb_original: part.length,
        cb_compressed: encrypted.length,
      });
    }
    mappings.push({
      filename: name(entry.path),
      size: data.length,
      flags: entry.flags ?? 0,
      sha_content: sha1(data),
      chunks: list,
      ...(entry.linktarget ? { linktarget: entry.linktarget } : {}),
    });
  }
  const payload = Buffer.from(
    Schema.ContentManifestPayload.encode(
      Schema.ContentManifestPayload.fromObject({ mappings }),
    ).finish(),
  );
  const metadata = Buffer.from(
    Schema.ContentManifestMetadata.encode(
      Schema.ContentManifestMetadata.fromObject({
        depot_id: 394360,
        filenames_encrypted: encryptNames,
      }),
    ).finish(),
  );
  const raw = Buffer.concat([
    u32(PAYLOAD_MAGIC),
    u32(payload.length),
    payload,
    u32(METADATA_MAGIC),
    u32(metadata.length),
    metadata,
    u32(END_MAGIC),
  ]);
  return { key, manifest: zip(raw), chunks };
}

module.exports = {
  buildDepot,
  encryptChunk,
  zip,
  vsza,
  vzip,
  sha1,
  SteamCrypto,
};
