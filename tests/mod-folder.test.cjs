"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");

// The dialog must state the rule the backend will enforce, and it must agree with
// the backend exactly — a dialog that accepts a name the backend rejects is worse
// than one that says nothing, because the user has already pressed the button.
test("the folder rule matches the backend for every rejected shape", async () => {
  const { folderProblem } = await import("../src/mod-folder.mjs");
  const rejected = [
    "my/mod",
    "my\\mod",
    "my:mod",
    "my*mod",
    "my?mod",
    "my<mod",
    "my>mod",
    "my|mod",
    'my"mod',
    "CON",
    "con.txt",
    "NUL",
    "COM1",
    "LPT9",
    "mod.",
    "mod ",
    " mod",
    "  ",
    "x".repeat(81),
    "\u0000bad",
  ];
  for (const value of rejected)
    assert.notEqual(
      folderProblem(value),
      "",
      `must reject ${JSON.stringify(value)}`,
    );
  for (const value of [
    "my_local_mod",
    "My First Mod",
    "mod-2",
    "1mod",
    "CONSOLE",
    "mod.2",
    "测试模组",
  ])
    assert.equal(
      folderProblem(value),
      "",
      `must accept ${JSON.stringify(value)}`,
    );
});

// The reason has to name the specific rule, not just say "invalid".
test("each rejection names its own rule", async () => {
  const { folderProblem } = await import("../src/mod-folder.mjs");
  const reasons = new Map();
  for (const value of ["my/mod", "CON", "mod.", " mod", "x".repeat(81)]) {
    const problem = folderProblem(value);
    assert.ok(
      problem && !reasons.has(problem),
      `${value} needs its own reason`,
    );
    reasons.set(problem, value);
  }
  assert.match(folderProblem("my/mod"), /\\ \/ : \* \?/);
  assert.match(folderProblem("CON"), /保留名称/);
});

// The backend reads its own copy of the rule; these fixtures must not drift apart.
test("the backend rejects and accepts the same names", async () => {
  const { folderProblem } = await import("../src/mod-folder.mjs");
  const modAuthoring = require("../electron/mod-authoring.cjs");
  const root = await fs.mkdtemp(
    path.join(require("node:os").tmpdir(), "ironclad-folder-"),
  );
  const userData = path.join(root, "user data");
  await fs.mkdir(userData, { recursive: true });
  try {
    for (const folder of [
      "my/mod",
      "CON",
      "mod.",
      " mod",
      "x".repeat(81),
      "my_local_mod",
      "测试模组",
    ]) {
      let error = null;
      try {
        await modAuthoring.createLocalMod({
          userData,
          input: {
            name: "Fixture",
            folder,
            version: "1.0.0",
            supportedVersion: "1.19.*",
            tags: [],
            description: "",
          },
        });
      } catch (failure) {
        error = failure;
      }
      const dialogRejects = folderProblem(folder) !== "";
      assert.equal(
        Boolean(error),
        dialogRejects,
        `dialog and backend disagree about ${JSON.stringify(folder)}`,
      );
      // Clean up whatever the accepted case created.
      await fs.rm(path.join(userData, "mod", `${folder}.mod`), { force: true });
      await fs.rm(path.join(userData, "mod", folder), {
        recursive: true,
        force: true,
      });
    }
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
