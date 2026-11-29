"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { createLauncherService } = require("../electron/launcher-service.cjs");
const { createModCoverageService } = require("../electron/mod-coverage.cjs");

// Round 50 measured two things about the coverage panel:
//   1. scanning then re-scanning cleared the report before awaiting, so a cancelled or
//      failed re-check discarded the result being read (fixed in the renderer);
//   2. reading an evidence row after a mod's file disappeared threw the raw Node error
//      "ENOENT: no such file or directory, lstat 'C:\\…'" — an absolute path in a dialog.
async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ironclad-r50-test-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const settingsPath = path.join(root, "app", "settings.json");
  const documents = path.join(root, "documents");
  const userData = path.join(
    documents,
    "Paradox Interactive",
    "Hearts of Iron IV",
  );
  const game = path.join(root, "game");
  const modRoot = path.join(userData, "mod");
  await fs.mkdir(path.dirname(settingsPath), { recursive: true });
  await fs.mkdir(modRoot, { recursive: true });
  await fs.mkdir(game, { recursive: true });
  await fs.writeFile(path.join(game, "hoi4.exe"), "fixture");
  await fs.writeFile(
    path.join(game, "launcher-settings.json"),
    '{"rawVersion":"1.19.5.0"}',
  );
  for (const name of ["alpha", "beta"]) {
    await fs.mkdir(path.join(modRoot, name, "common", "ideas"), {
      recursive: true,
    });
    await fs.writeFile(
      path.join(modRoot, `${name}.mod`),
      `name="${name}"\npath="mod/${name}"\n`,
    );
    await fs.writeFile(
      path.join(modRoot, name, "common", "ideas", "a.txt"),
      `# ${name}\nidea_one = { }\n`,
    );
  }
  const launcher = createLauncherService({
    settingsPath,
    documentsPath: documents,
    steamRoots: [],
    processProbe: async () => null,
    spawnProcess: () => {
      throw new Error("never spawn");
    },
  });
  await launcher.saveSettings({
    gameDirectory: game,
    playsets: [
      {
        id: "default",
        name: "默认预设",
        modOrder: ["local:alpha.mod", "local:beta.mod"],
        modIds: ["local:alpha.mod", "local:beta.mod"],
      },
    ],
    activePlaysetId: "default",
  });
  const coverage = createModCoverageService({ launcher });
  return { root, modRoot, coverage };
}

test("a same-path group is found and its evidence reads back", async (t) => {
  const f = await fixture(t);
  const report = await f.coverage.scan();
  assert.equal(report.counts.files, 2);
  const group = report.groups.find((item) => item.kind === "same-path");
  assert.ok(group, "the shared file is reported");
  assert.equal(group.evidence.length, 2);
  const snippet = await f.coverage.readEvidence(
    report.id,
    group.evidence[0].id,
  );
  assert.ok(snippet.text.includes("idea_one"));
  assert.equal(snippet.firstLine, 1);
});

test("a vanished evidence file reports a user-facing message, not a Node path", async (t) => {
  const f = await fixture(t);
  const report = await f.coverage.scan();
  const group = report.groups.find((item) => item.kind === "same-path");
  const evidence = group.evidence[0];
  await fs.rm(path.join(f.modRoot, "alpha", "common", "ideas", "a.txt"));
  const error = await f.coverage
    .readEvidence(report.id, evidence.id)
    .then(() => null)
    .catch((failure) => failure);
  assert.ok(error, "reading the evidence must fail");
  assert.match(error.message, /证据文件已变化/);
  // The raw Node error carries an absolute path; it must not reach the dialog.
  assert.doesNotMatch(error.message, /ENOENT/);
  assert.doesNotMatch(error.message, /[A-Za-z]:\\/);
});

test("an unknown report id is rejected without touching the disk", async (t) => {
  const f = await fixture(t);
  const report = await f.coverage.scan();
  const group = report.groups.find((item) => item.kind === "same-path");
  await assert.rejects(
    f.coverage.readEvidence("someone-else", group.evidence[0].id),
    /证据报告已失效/,
  );
});

test("a second scan replaces the first, and the old report id stops working", async (t) => {
  const f = await fixture(t);
  const first = await f.coverage.scan();
  const group = first.groups.find((item) => item.kind === "same-path");
  await f.coverage.scan();
  await assert.rejects(
    f.coverage.readEvidence(first.id, group.evidence[0].id),
    /证据报告已失效/,
  );
});
