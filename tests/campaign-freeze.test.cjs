"use strict";

// Freezing a campaign (contract 7.4). The narrow point of these tests: the copies are
// local projects, the frozen playset contains only those copies, and a failure in the
// middle leaves no project and no playset behind.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createCampaignService } = require("../electron/campaigns.cjs");

async function fixture(t, { failOn = null } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ironclad-freeze-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const user = path.join(root, "user");
  const saves = path.join(user, "save games");
  const modsRoot = path.join(root, "mods");
  await fs.mkdir(saves, { recursive: true });
  for (const name of ["alpha", "beta"]) {
    await fs.mkdir(path.join(modsRoot, name), { recursive: true });
    await fs.writeFile(
      path.join(modsRoot, name, "descriptor.mod"),
      "name=" + name,
    );
    await fs.writeFile(
      path.join(modsRoot, name, "content.txt"),
      "x".repeat(100),
    );
  }
  await fs.writeFile(path.join(saves, "China.hoi4"), 'HOI4txt\nplayer="CHI"\n');
  const state = {
    settings: {
      activeGameInstanceId: "default",
      gameInstances: [{ id: "default", name: "默认版本" }],
      activePlaysetId: "a",
      playsets: [
        {
          id: "a",
          name: "战役组合",
          modIds: ["workshop:1", "workshop:2"],
          modOrder: ["workshop:1", "workshop:2"],
          modReferences: [],
          disabledDlcIds: null,
          unmappedDlcIds: [],
        },
      ],
      gameOptions: {},
      launchMode: "normal",
    },
    game: { found: true, version: "1.19.4", directory: root },
    paths: { userData: user },
    gameOptions: { values: {} },
    dlc: {
      items: [{ id: "dlc1", installed: true, enabled: true }],
      disabledIds: [],
    },
    mods: [
      {
        id: "workshop:1",
        name: "Alpha",
        source: "workshop",
        available: true,
        contentPath: path.join(modsRoot, "alpha"),
      },
      {
        id: "workshop:2",
        name: "Beta",
        source: "workshop",
        available: true,
        contentPath: path.join(modsRoot, "beta"),
      },
    ],
  };
  const createdProjects = [];
  const deletedProjects = [];
  const service = createCampaignService({
    storageDirectory: path.join(root, "storage"),
    launcher: {
      getState: async () => state,
      saveSettings: async (patch) => {
        if (patch.playsets) state.settings.playsets = patch.playsets;
        if (patch.activePlaysetId)
          state.settings.activePlaysetId = patch.activePlaysetId;
        return state.settings;
      },
    },
    isGameRunning: async () => false,
    launchRecords: async () => [],
    freeze: {
      createProject: async ({ modId, name }) => {
        if (failOn === name) throw new Error("下载未完成，无法创建副本。");
        const project = { id: "project-" + name };
        createdProjects.push(project.id);
        // The library scan picks the copy up as a local mod with a projectId.
        state.mods.push({
          id: "local:project:" + project.id,
          name,
          source: "local",
          projectId: project.id,
          available: true,
          contentPath: path.join(modsRoot, name.toLowerCase()),
        });
        return project;
      },
      deleteProject: async (id) => {
        deletedProjects.push(id);
        state.mods = state.mods.filter((mod) => mod.projectId !== id);
      },
    },
  });
  const record = await service.bind({
    savePath: path.join(saves, "China.hoi4"),
    name: "中国战役",
  });
  return { root, state, service, record, createdProjects, deletedProjects };
}

test("the plan counts only the Steam mods the campaign actually ran with", async (t) => {
  const { service, record } = await fixture(t);
  const plan = await service.planFreeze(record.id);
  assert.equal(plan.modCount, 2);
  assert.deepEqual(
    plan.mods.map((mod) => mod.modId),
    ["workshop:1", "workshop:2"],
  );
  assert.ok(plan.bytes >= 200);
});

test("freezing creates the copies, a frozen playset and records the ids", async (t) => {
  const { service, record, state, createdProjects } = await fixture(t);
  const result = await service.freeze(record.id);
  assert.deepEqual(result.projectIds, ["project-Alpha", "project-Beta"]);
  assert.equal(createdProjects.length, 2);
  const playset = state.settings.playsets.find(
    (item) => item.id === result.playsetId,
  );
  assert.equal(playset.name, "中国战役 · 冻结");
  assert.deepEqual(playset.modIds, [
    "local:project:project-Alpha",
    "local:project:project-Beta",
  ]);
  assert.deepEqual(playset.modOrder, playset.modIds);
  assert.equal(state.settings.activePlaysetId, playset.id);
  const listed = await service.list();
  assert.equal(listed.campaigns[0].frozen.playsetId, playset.id);
  assert.equal(listed.campaigns[0].status.kind, "frozen");
});

test("a failure in the middle rolls back every copy and leaves no playset", async (t) => {
  const { service, record, state, deletedProjects } = await fixture(t, {
    failOn: "Beta",
  });
  const before = state.settings.playsets.length;
  await assert.rejects(() => service.freeze(record.id), /下载/);
  assert.deepEqual(deletedProjects, ["project-Alpha"]);
  assert.equal(state.settings.playsets.length, before);
  assert.equal(
    state.mods.some((mod) => mod.projectId),
    false,
  );
});

test("unfreezing clears the freeze and goes back to the previous playset", async (t) => {
  const { service, record, state } = await fixture(t);
  const frozen = await service.freeze(record.id);
  const unfrozen = await service.unfreeze(record.id);
  assert.equal(unfrozen.frozen, undefined);
  assert.equal(state.settings.activePlaysetId, "a");
  // The copies stay in the local projects; only the campaign changes back.
  assert.equal(
    state.settings.playsets.some((p) => p.id === frozen.playsetId),
    true,
  );
});

test("freeze progress is reported and reset when done", async (t) => {
  const { service, record } = await fixture(t);
  assert.equal((await service.getFreezeProgress()).running, false);
  await service.freeze(record.id);
  assert.equal((await service.getFreezeProgress()).running, false);
});
