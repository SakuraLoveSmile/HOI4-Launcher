"use strict";

// Errors that would fail every remaining mod of a batch the same way.
const BATCH_STOPPERS = new Set([
  "PROJECT_GAME_RUNNING",
  "PROJECT_REPOSITORY_MISSING",
  "PROJECT_UNSAFE_PATH",
]);

// A project name the record accepts (1–120 plain characters).
function projectName(name, fallback) {
  const value = String(name || "")
    .replace(/[\0-\x1f\x7f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  let result = "";
  for (const character of value || fallback) {
    if (result.length + character.length > 120) break;
    result += character;
  }
  return result.trim() || fallback;
}

// Small desktop boundary: renderer supplies known IDs and choices; only native
// dialogs or the source resolver can introduce filesystem paths.
function createModProjectController({
  projects,
  upstream,
  launcher,
  chooseOpen,
  chooseSave,
  chooseDirectory = async () => null,
  openPath,
  runMutation = (fn) => fn(),
}) {
  const object = (v) =>
    v !== null && typeof v === "object" && !Array.isArray(v);
  const fields = (v, keys) => {
    if (!object(v) || Object.keys(v).some((key) => !keys.includes(key)))
      throw new Error("项目操作参数无效。");
  };
  // { total, done } while "收入仓库" runs, for the page to show progress.
  let adoption = null;

  // docs/mod-repository.md 6.2: each adopted mod takes the original's place in the
  // active playset, keeping its position and whether it was enabled. Other
  // playsets keep the original (multiplayer groups may need it) and are counted.
  async function switchActivePlayset(adopted) {
    const state = await launcher.getState();
    const mapping = new Map(adopted.map((item) => [item.modId, item]));
    const uses = (playset) =>
      (playset.modOrder?.length ? playset.modOrder : playset.modIds).some(
        (key) => mapping.has(key),
      );
    const active = state.settings.playsets.find(
      (item) => item.id === state.settings.activePlaysetId,
    );
    const otherPlaysets = state.settings.playsets.filter(
      (item) => item.id !== active?.id && uses(item),
    ).length;
    if (!active || !adopted.length || !uses(active))
      return { replaced: [], otherPlaysets };
    const order = active.modOrder?.length ? active.modOrder : active.modIds;
    const enabled = new Set(active.modIds);
    const modOrder = [];
    const switchedOn = new Set();
    const replaced = [];
    for (const key of order) {
      const hit = mapping.get(key);
      const target = hit ? hit.projectModId : key;
      if (hit) replaced.push(key);
      if (modOrder.includes(target)) continue;
      modOrder.push(target);
      if (enabled.has(key)) switchedOn.add(target);
    }
    const modReferences = (active.modReferences || []).filter(
      (ref) => !mapping.has(ref.id) && modOrder.includes(ref.id),
    );
    for (const key of replaced) {
      const hit = mapping.get(key);
      modReferences.push({
        id: hit.projectModId,
        name: hit.name,
        source: "local",
        remoteId: null,
      });
    }
    await launcher.saveSettings({
      playsets: state.settings.playsets.map((item) =>
        item.id === active.id
          ? {
              ...item,
              modOrder,
              modIds: modOrder.filter((key) => switchedOn.has(key)),
              modReferences,
            }
          : item,
      ),
    });
    return { replaced, otherPlaysets };
  }

  return {
    getModRepository: async () => ({
      ...(await projects.getRepository()),
      adoption: adoption ? { ...adoption } : null,
    }),
    chooseModRepository: async () => {
      if (projects.isBusy())
        throw new Error("本地项目正在处理文件，请等待完成后再更换仓库位置。");
      const directory = await chooseDirectory();
      if (!directory) return null;
      return projects.setRepository(directory);
    },
    clearModRepository: async () => {
      if (projects.isBusy())
        throw new Error("本地项目正在处理文件，请等待完成后再更换仓库位置。");
      return projects.setRepository(null);
    },
    openModRepository: async () => {
      const repository = await projects.getRepository();
      if (!repository.root || !repository.available)
        throw new Error("模组仓库文件夹不存在，请重新选择位置。");
      const error = await openPath(repository.root);
      if (error) throw new Error(error);
      return true;
    },
    // Copies each selected mod into the repository as a project, then switches the
    // active playset over. One failure does not stop the others.
    adoptMods: (input) =>
      runMutation(async () => {
        fields(input, ["modIds"]);
        const ids = input.modIds;
        if (
          !Array.isArray(ids) ||
          !ids.length ||
          ids.length > 200 ||
          ids.some((v) => typeof v !== "string" || !v || v.length > 4096)
        )
          throw new Error("请选择要收入仓库的模组。");
        const repository = await projects.getRepository();
        if (!repository.root) throw new Error("请先选择模组仓库位置。");
        if (!repository.available)
          throw new Error(
            "模组仓库文件夹不存在：" + repository.root + "。请重新选择位置。",
          );
        const wanted = [...new Set(ids)];
        const results = [];
        adoption = { total: wanted.length, done: 0 };
        try {
          let stopped = null;
          for (const modId of wanted) {
            if (stopped) {
              results.push({ modId, ok: false, error: stopped });
              continue;
            }
            try {
              const source = await upstream.adoptionSource(modId);
              const project = await projects.create({
                sourcePath: source.sourcePath,
                sourceModId: source.sourceModId,
                descriptorText: source.descriptorText,
                upstreamRef: source.upstreamRef,
                checkSource: source.checkSource,
                name: projectName(source.name, modId),
                baselineKnown: source.baselineKnown,
              });
              results.push({
                modId,
                ok: true,
                projectId: project.id,
                projectModId: project.modId,
                name: project.name,
                workPath: project.workPath,
                baselineKnown: source.baselineKnown,
                from: source.from,
              });
            } catch (error) {
              const message = error?.message || "收入仓库失败。";
              results.push({ modId, ok: false, error: message });
              if (BATCH_STOPPERS.has(error?.code)) stopped = message;
            }
            adoption.done++;
          }
          const adopted = results.filter((item) => item.ok);
          const switched = adopted.length
            ? await switchActivePlayset(adopted)
            : { replaced: [], otherPlaysets: 0 };
          return { results, ...switched, state: await launcher.getState() };
        } finally {
          adoption = null;
        }
      }),
    getModProjects: () => projects.list(),
    inspectModProject: (id) => projects.inspect(id),
    createModProject: (input) =>
      runMutation(async () => {
        fields(input, ["modId", "name", "baselineKnown"]);
        if (typeof input.baselineKnown !== "boolean")
          throw new Error("请明确原版基线状态。");
        const source = await upstream.sourceForMod(input.modId, {
          requireStable: input.baselineKnown,
        });
        return projects.create({
          ...source,
          name: input.name,
          baselineKnown: input.baselineKnown,
        });
      }),
    importModProject: (input) =>
      runMutation(async () => {
        fields(input, ["kind", "name", "baselineKnown"]);
        if (!["folder", "zip", "backup"].includes(input.kind))
          throw new Error("项目导入类型无效。");
        const sourcePath = await chooseOpen(input.kind);
        if (!sourcePath) return null;
        if (input.kind === "backup") return projects.importProject(sourcePath);
        if (typeof input.baselineKnown !== "boolean")
          throw new Error("请明确原版基线状态。");
        return projects.create({
          name: input.name,
          sourcePath,
          upstreamRef: null,
          baselineKnown: input.baselineKnown,
        });
      }),
    linkModProject: (id, modId) =>
      runMutation(async () => {
        if (modId === null) return projects.setUpstream(id, null);
        const source = await upstream.sourceForMod(modId);
        if (!source.upstreamRef)
          throw new Error("请选择 Steam 来源模组。");
        return projects.setUpstream(id, source.upstreamRef);
      }),
    importModProjectCandidate: (id) =>
      runMutation(async () => {
        const project = await projects.get(id);
        const sourcePath = await chooseOpen("candidate");
        if (!sourcePath) return null;
        return projects.captureCandidate(id, {
          sourcePath,
          upstreamRef: project.upstreamRef,
        });
      }),
    checkpointModProject: (id, name) =>
      runMutation(() => projects.checkpoint(id, name)),
    restoreModProject: (id, snapshotId) =>
      runMutation(() => projects.restore(id, snapshotId)),
    prepareModProjectMerge: (id) =>
      runMutation(() => projects.prepareMerge(id)),
    previewModProjectMerge: (id, planId, decisions) =>
      runMutation(() => projects.previewMerge(id, planId, decisions)),
    readModProjectMergeFile: (id, planId, file) =>
      projects.readMergeFile(id, planId, file),
    applyModProjectMerge: (id, planId, decisions) =>
      runMutation(() => projects.applyMerge(id, planId, decisions)),
    exportModProject: (id) =>
      runMutation(async () => {
        await projects.get(id);
        const destination = await chooseSave();
        return destination ? projects.exportProject(id, destination) : null;
      }),
    openModProject: async (id) => {
      const project = await projects.get(id);
      const error = await openPath(project.workPath);
      if (error) throw new Error(error);
      return true;
    },
    pinModProject: (id, snapshotId) =>
      runMutation(async () => {
        const project = await projects.get(id);
        if (snapshotId !== null) await projects.resolveVersion(id, snapshotId);
        const state = await launcher.getState();
        if (
          require("node:path").resolve(project.userData).toLowerCase() !==
          require("node:path").resolve(state.paths.userData).toLowerCase()
        )
          throw new Error("项目属于其他游戏用户目录，请切回原目录后操作。");
        const active = state.settings.playsets.find(
          (item) => item.id === state.settings.activePlaysetId,
        );
        const modOrder = [
          ...new Set([...(active.modOrder || active.modIds), project.modId]),
        ];
        const modIds = modOrder.filter(
          (key) =>
            key === project.modId ||
            (active.modIds.includes(key) &&
              key !== project.upstreamRef?.modId &&
              key !== project.originRef?.modId &&
              key !== project.originModId),
        );
        const modReferences = (active.modReferences || []).filter(
          (ref) => ref.id !== project.modId,
        );
        modReferences.push({
          id: project.modId,
          name: project.name,
          source: "local",
          remoteId: null,
          ...(snapshotId === null ? {} : { version: snapshotId }),
        });
        await launcher.saveSettings({
          playsets: state.settings.playsets.map((item) =>
            item.id === active.id
              ? { ...item, modOrder, modIds, modReferences }
              : item,
          ),
        });
        return launcher.getState();
      }),
    checkModProjectUpstream: (id) => upstream.check(id),
    fetchModProjectUpstream: (id) => upstream.start(id),
    getModProjectUpstream: () => upstream.getState(),
    cancelModProjectUpstream: () => upstream.cancel(),
    // Round 48: a project publishes a mod that `canDelete` refuses to remove, so this is
    // the only exit. The service moves the published content into the recoverable mod
    // trash and refuses while a playset still pins it.
    removeModProject: (id) =>
      runMutation(async () => {
        const result = await projects.remove(id);
        return { ...result, state: await launcher.getState() };
      }),
  };
}
module.exports = { createModProjectController };
