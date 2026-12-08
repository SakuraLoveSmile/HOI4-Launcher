"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const ContentManifest = require("steam-user/components/content_manifest.js");
const CdnCompression = require("steam-user/components/cdn_compression.js");
const depot = require("../electron/workshop-depot.cjs");
const {
  buildDepot,
  encryptChunk,
  zip,
  vsza,
  vzip,
  sha1,
  SteamCrypto,
} = require("./fixtures/workshop-cdn.cjs");

const file = (filename, data, extra = {}) => {
  const bytes = Buffer.from(data);
  return {
    filename,
    size: String(bytes.length),
    flags: 0,
    sha_content: sha1(bytes).toString("hex"),
    chunks: bytes.length
      ? [
          {
            sha: sha1(bytes).toString("hex"),
            offset: "0",
            cb_original: bytes.length,
            cb_compressed: bytes.length + 9,
          },
        ]
      : [],
    ...extra,
  };
};

test("manifest paths stay inside the item and are created exactly as listed", () => {
  assert.equal(
    depot.safeRelativePath("common/national_focus/x.txt"),
    "common/national_focus/x.txt",
  );
  assert.equal(
    depot.safeRelativePath("gfx\\flags\\GER.tga"),
    "gfx/flags/GER.tga",
  );
  assert.equal(depot.safeRelativePath("cafe\u0301.txt"), "caf\u00e9.txt");
  for (const unsafe of [
    "",
    "../x",
    "a/../../x",
    "/etc/passwd",
    "C:/Windows/x",
    "c:x",
    "a//b",
    "./a",
    "a/./b",
    "con",
    "CON.txt",
    "gfx/aux.dds",
    "lpt1",
    "com¹.txt",
    "name.",
    "name ",
    "a:stream",
    "a*b",
    'a"b',
    "a\u0000b",
    "a\nb",
    "x".repeat(256),
  ])
    assert.equal(depot.safeRelativePath(unsafe), null, JSON.stringify(unsafe));
});

test("the write plan deduplicates chunks and lists parent directories first", () => {
  const plan = depot.planManifest({
    files: [
      { filename: "gfx", flags: 64, size: "0", chunks: [] },
      file("descriptor.mod", 'name="A"'),
      file("gfx/a.txt", "same"),
      file("gfx/deep/b.txt", "same"),
      file("empty.txt", ""),
    ],
  });
  assert.deepEqual(plan.directories, ["gfx", "gfx/deep"]);
  assert.equal(plan.files.length, 4);
  assert.equal(plan.chunks.length, 2);
  const shared = plan.chunks.find((chunk) => chunk.targets.length === 2);
  assert.deepEqual(
    shared.targets.map((target) => target.path),
    ["gfx/a.txt", "gfx/deep/b.txt"],
  );
  assert.equal(plan.totalBytes, 'name="A"'.length + 8);
  assert.equal(plan.hasDescriptor, true);
});

test("the write plan refuses links, collisions, holes and size limits", () => {
  const cases = [
    [{ files: [file("a.txt", "x", { flags: 512 })] }, /符号链接/],
    [{ files: [file("a.txt", "x", { linktarget: "../../x" })] }, /符号链接/],
    [{ files: [file("A.txt", "x"), file("a.txt", "y")] }, /大小写冲突/],
    [
      { files: [file("a", "x"), file("a/b.txt", "y")] },
      /大小写冲突|既是文件又是目录/,
    ],
    [{ files: [file("../a", "x")] }, /不安全/],
    [{ files: [{ ...file("a.txt", "xx"), size: "3" }] }, /不一致/],
    [
      {
        files: [
          {
            ...file("a.txt", "xx"),
            chunks: [{ sha: "a".repeat(40), offset: "1", cb_original: 2 }],
          },
        ],
      },
      /不完整/,
    ],
    [{ files: [{ ...file("a.txt", "xx"), sha_content: null }] }, /校验值/],
    [
      { files: [file("a.txt", "x"), file("b.txt", "y")] },
      /文件数/,
      { files: 1 },
    ],
    [{ files: [file("a.txt", "xyz")] }, /GiB/, { bytes: 2 }],
    [{ nope: true }, /格式无效/],
  ];
  for (const [manifest, pattern, limits] of cases)
    assert.throws(() => depot.planManifest(manifest, limits), pattern);
  try {
    depot.planManifest({ files: [file("../a", "x")] });
  } catch (error) {
    assert.equal(error.code, "DEPOT_UNSAFE_PATH");
  }
});

test("chunks decrypt, unzip and must match their hash and size", async () => {
  const key = crypto.randomBytes(32);
  const plain = crypto.randomBytes(5000);
  const raw = encryptChunk(plain, key);
  const expected = { sha: sha1(plain).toString("hex"), size: plain.length };
  assert.deepEqual(await depot.decodeChunk(raw, key, expected), plain);
  await assert.rejects(
    depot.decodeChunk(raw, key, { ...expected, sha: "0".repeat(40) }),
    { code: "DEPOT_CHUNK_CORRUPT" },
  );
  await assert.rejects(depot.decodeChunk(raw, key, { ...expected, size: 1 }), {
    code: "DEPOT_CHUNK_CORRUPT",
  });
  await assert.rejects(
    depot.decodeChunk(raw, crypto.randomBytes(32), expected),
    { code: "DEPOT_CHUNK_CORRUPT" },
  );
  await assert.rejects(
    depot.decodeChunk(Buffer.alloc(0), key, expected),
    /为空/,
  );
  await assert.rejects(
    depot.decodeChunk(raw, Buffer.alloc(16), expected),
    /密钥/,
  );
});

test("a wrong key or damaged ciphertext fails at once instead of crashing later", async () => {
  // steam-crypto reported this as an unhandled stream 'error' after returning.
  const key = crypto.randomBytes(32);
  const sealed = SteamCrypto.symmetricEncrypt(Buffer.from("payload"), key);
  assert.equal(depot.symmetricDecrypt(sealed, key).toString(), "payload");
  let failures = 0;
  for (let attempt = 0; attempt < 64; attempt++) {
    try {
      depot.symmetricDecrypt(sealed, crypto.randomBytes(32));
    } catch {
      failures++;
    }
  }
  // PKCS#7 padding lets about 1 in 256 wrong keys through; the hash check stops those.
  assert.ok(failures >= 60, `only ${failures} of 64 wrong keys were refused`);
  assert.throws(() => depot.symmetricDecrypt(sealed.subarray(0, 20), key));
  await new Promise((resolve) => setImmediate(resolve));
});

test("zstd and LZMA chunks decode, and a frame claiming another size is refused", async () => {
  const key = crypto.randomBytes(32);
  const plain = Buffer.from("focus = { id = TEST cost = 10 }\n".repeat(400));
  const expected = { sha: sha1(plain).toString("hex"), size: plain.length };
  assert.deepEqual(
    await depot.decodeChunk(encryptChunk(plain, key, "zstd"), key, expected),
    plain,
  );
  const lzma = SteamCrypto.symmetricEncrypt(await vzip(plain), key);
  assert.deepEqual(await depot.decodeChunk(lzma, key, expected), plain);
  const lying = SteamCrypto.symmetricEncrypt(
    vsza(plain, { size: plain.length * 1000 }),
    key,
  );
  await assert.rejects(depot.decodeChunk(lying, key, expected), {
    code: "DEPOT_CHUNK_CORRUPT",
  });
  const unknown = SteamCrypto.symmetricEncrypt(
    Buffer.from("XXXXnot compressed"),
    key,
  );
  await assert.rejects(depot.decodeChunk(unknown, key, expected), {
    code: "DEPOT_CHUNK_CORRUPT",
  });
});

test("manifests decode with plain and encrypted file names", async () => {
  const entries = [
    { path: "descriptor.mod", data: Buffer.from('name="Test"\n') },
    { path: "common", directory: true },
    { path: "common/a.txt", data: crypto.randomBytes(200) },
  ];
  for (const encryptNames of [false, true]) {
    const built = buildDepot(entries, { encryptNames });
    const manifest = await depot.decodeManifest(built.manifest, built.key);
    assert.deepEqual(manifest.files.map((entry) => entry.filename).sort(), [
      "common",
      "common/a.txt",
      "descriptor.mod",
    ]);
    const plan = depot.planManifest(manifest);
    assert.equal(plan.files.length, 2);
    assert.equal(plan.hasDescriptor, true);
  }
  const encrypted = buildDepot(entries, { encryptNames: true });
  await assert.rejects(
    depot.decodeManifest(encrypted.manifest, null),
    /没有解密密钥/,
  );
  await assert.rejects(
    depot.decodeManifest(Buffer.from("PK\u0003\u0004broken"), null),
    /解压失败/,
  );
  await assert.rejects(
    depot.decodeManifest(zip(Buffer.from("not a manifest")), null),
    /解析失败/,
  );
  // The fixture really is what steam-user parses.
  const raw = await CdnCompression.unzip(buildDepot(entries).manifest);
  assert.equal(ContentManifest.parse(raw).files.length, 3);
});

test("pasted links and IDs become unique item IDs in order", () => {
  assert.deepEqual(
    depot.parseItemReferences(
      [
        "https://steamcommunity.com/sharedfiles/filedetails/?id=3366697523&searchtext=",
        "steam://url/CommunityFilePage/1521695605",
        "https://steamcommunity.com/workshop/filedetails/2076426030",
        "3366697523，0001234；0",
        "https://example.com/?id=99 not-an-id",
      ].join("\n"),
    ),
    ["3366697523", "1521695605", "2076426030", "1234", "99"],
  );
  assert.deepEqual(depot.parseItemReferences(null), []);
  const many = Array.from({ length: 250 }, (_, index) =>
    String(index + 1),
  ).join(" ");
  assert.equal(depot.parseItemReferences(many).length, depot.LIMITS.batchItems);
});

test("free space needed covers the item plus a margin", () => {
  assert.equal(depot.requiredSpace(0), 64 * 1024 * 1024);
  assert.equal(depot.requiredSpace(1000), 1100 + 64 * 1024 * 1024);
});
