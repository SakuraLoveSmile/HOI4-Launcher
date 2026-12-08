const { contextBridge, ipcRenderer, webUtils } = require("electron");

// Electron's Error serialization discards custom fields. Known diagnostics use
// an explicit data envelope; the public API still rejects with an Error.
async function invoke(...args) {
  const result = await ipcRenderer.invoke(...args);
  if (
    result &&
    result.__ironcladDiagnosticError === 1 &&
    typeof result.message === "string"
  ) {
    const error = new Error(result.message);
    error.diagnostic = result.diagnostic;
    if (typeof result.code === "string") error.code = result.code;
    throw error;
  }
  return result;
}

contextBridge.exposeInMainWorld("launcher", {
  ...Object.fromEntries(
    [
      "getModProjects",
      "inspectModProject",
      "createModProject",
      "importModProject",
      "linkModProject",
      "importModProjectCandidate",
      "checkpointModProject",
      "restoreModProject",
      "prepareModProjectMerge",
      "readModProjectMergeFile",
      "previewModProjectMerge",
      "applyModProjectMerge",
      "exportModProject",
      "openModProject",
      "pinModProject",
      "checkModProjectUpstream",
      "fetchModProjectUpstream",
      "getModProjectUpstream",
      "cancelModProjectUpstream",
      "removeModProject",
      "getModRepository",
      "chooseModRepository",
      "clearModRepository",
      "openModRepository",
      "adoptMods",
    ].map((method) => [
      method,
      (...args) =>
        invoke(
          `projects:${method.replace(/[A-Z]/g, (letter) => "-" + letter.toLowerCase())}`,
          ...args,
        ),
    ]),
  ),
  getState: () => invoke("launcher:state"),
  // Launcher download (docs/mod-repository.md): own Steam account, no client.
  getDirectState: () => invoke("direct:state"),
  probeDirectNetwork: (options) => invoke("direct:probe", options),
  startDirectLogin: (input) => invoke("direct:login", input),
  submitDirectLoginCode: (code) => invoke("direct:login-code", code),
  cancelDirectLogin: () => invoke("direct:login-cancel"),
  logoutDirect: () => invoke("direct:logout"),
  lookupDirectItems: (text) => invoke("direct:lookup", text),
  downloadDirectItems: (ids, options) =>
    invoke("direct:download", ids, options),
  cancelDirectDownload: (jobId) => invoke("direct:cancel", jobId),
  clearDirectJobs: () => invoke("direct:clear-jobs"),
  checkDirectUpdates: () => invoke("direct:check-updates"),
  removeDirectItems: (ids) => invoke("direct:remove", ids),
  setDirectSettings: (input) => invoke("direct:settings", input),
  chooseDirectLibrary: () => invoke("direct:choose-library"),
  resetDirectLibrary: () => invoke("direct:reset-library"),
  openDirectLibrary: (id) => invoke("direct:open", id),
  getLauncherUpdate: () => invoke("update:state"),
  checkLauncherUpdate: () => invoke("update:check"),
  downloadLauncherUpdate: () => invoke("update:download"),
  cancelLauncherUpdate: () => invoke("update:cancel"),
  installLauncherUpdate: () => invoke("update:install"),
  openLauncherUpdateLog: () => invoke("update:log"),
  openLauncherReleases: () => invoke("update:releases"),
  scanModCoverage: () => invoke("coverage:scan"),
  getModCoverageProgress: () => invoke("coverage:progress"),
  cancelModCoverage: () => invoke("coverage:cancel"),
  readModCoverageEvidence: (reportId, evidenceId) =>
    invoke("coverage:evidence", reportId, evidenceId),
  getPlaysetSnapshots: () => invoke("snapshots:state"),
  getPlaysetSnapshotProgress: () => invoke("snapshots:progress"),
  cancelPlaysetSnapshot: () => invoke("snapshots:cancel"),
  createPlaysetSnapshot: (input) => invoke("snapshots:create", input),
  verifyPlaysetSnapshot: (id) => invoke("snapshots:verify", id),
  restorePlaysetSnapshot: (id) => invoke("snapshots:restore", id),
  discardPlaysetSnapshot: (id) => invoke("snapshots:discard", id),
  openPlaysetSnapshotFolder: (id) => invoke("snapshots:folder", id),
  getCampaigns: () => invoke("campaigns:state"),
  getCampaignProgress: () => invoke("campaigns:progress"),
  cancelCampaignCheck: () => invoke("campaigns:cancel"),
  bindCampaign: (input) => invoke("campaigns:bind", input),
  discoverCampaigns: () => invoke("campaigns:discover"),
  prepareCampaignContinue: (id) => invoke("campaigns:prepare-continue", id),
  planCampaignFreeze: (id) => invoke("campaigns:plan-freeze", id),
  freezeCampaign: (id) => invoke("campaigns:freeze", id),
  getCampaignFreezeProgress: () => invoke("campaigns:freeze-progress"),
  cancelCampaignFreeze: () => invoke("campaigns:cancel-freeze"),
  unfreezeCampaign: (id) => invoke("campaigns:unfreeze", id),
  getCampaignLog: (id) => invoke("campaigns:log", id),
  // Drop import (contract 12.1): the renderer gets a path only through webUtils.
  getOnboardingSnapshot: () => invoke("onboarding:snapshot"),
  // Desktop integration (contract 13.3): the main process asks the renderer to move.
  onDesktopNavigate: (callback) => {
    const handler = (_event, payload) => callback?.(payload);
    ipcRenderer.on("desktop:navigate", handler);
    return () => ipcRenderer.removeListener("desktop:navigate", handler);
  },
  getDroppedFilePath: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return "";
    }
  },
  inspectDrop: (path) => invoke("drop:inspect", path),
  commitDrop: (input) => invoke("drop:commit", input),
  undoDrop: (token) => invoke("drop:undo", token),
  getCrashTriage: () => invoke("triage:state"),
  startCrashTriage: (input) => invoke("triage:start", input),
  answerCrashTriage: (input) => invoke("triage:answer", input),
  stepBackCrashTriage: () => invoke("triage:step-back"),
  restartCrashTriage: () => invoke("triage:restart"),
  endCrashTriage: () => invoke("triage:end"),
  restoreCrashTriage: (session) => invoke("triage:restore", session),
  setCampaignNextNote: (id, text) =>
    invoke("campaigns:set-next-note", id, text),
  bindCampaignFile: (input) => invoke("campaigns:bind-file", input),
  dismissCampaignSaves: (input) => invoke("campaigns:dismiss", input),
  updateCampaign: (id, input) => invoke("campaigns:update", id, input),
  reviewCampaign: (id) => invoke("campaigns:review", id),
  reviewContinueCampaign: () => invoke("campaigns:review-current"),
  acceptCampaignEnvironment: (id) => invoke("campaigns:accept", id),
  restoreCampaignConfiguration: (id) => invoke("campaigns:restore-config", id),
  backupCampaign: (id) => invoke("campaigns:backup", id),
  restoreCampaignBackup: (id, backupId) =>
    invoke("campaigns:restore-backup", id, backupId),
  openCampaignFolder: (id) => invoke("campaigns:folder", id),
  detectGame: () => invoke("launcher:detect"),
  saveSettings: (patch) => invoke("launcher:save", patch),
  selectGameDirectory: () => invoke("launcher:choose"),
  createGameInstance: (input) => invoke("instances:create", input),
  switchGameInstance: (id) => invoke("instances:switch", id),
  renameGameInstance: (input) => invoke("instances:rename", input),
  removeGameInstance: (id) => invoke("instances:remove", id),
  launchGame: (request) => invoke("launcher:launch", request),
  getLaunchStatus: () => invoke("launcher:status"),
  getLaunchRecords: (query) => invoke("launches:list", query),
  getLaunchChanges: () => invoke("launches:changes"),
  getGamePerformance: () => invoke("performance:state"),
  getGamePerformanceSession: (id) => invoke("performance:session", id),
  setGamePerformanceEnabled: (enabled) =>
    invoke("performance:enabled", enabled),
  setGamePerformanceNotes: (id, notes) =>
    invoke("performance:notes", id, notes),
  compareGamePerformance: (beforeId, afterId) =>
    invoke("performance:compare", beforeId, afterId),
  getCachePlan: () => invoke("maintenance:plan"),
  listCacheBackups: () => invoke("maintenance:list"),
  clearCache: (ids) => invoke("maintenance:clear", ids),
  restoreCacheBackup: (id) => invoke("maintenance:restore", id),
  deleteCacheBackup: (id) => invoke("maintenance:delete", id),
  createLocalMod: (input) => invoke("mods:create", input),
  getLocalModMetadata: (id) => invoke("mods:metadata", id),
  getModThumbnail: (id) => invoke("mods:thumbnail", id),
  setModDisplayName: (input) => invoke("mods:display-name", input),
  resetModDisplayName: (id) => invoke("mods:reset-name", id),
  getLocalizedModName: (id) => invoke("mods:localized-name", id),
  updateMod: (id) => invoke("mods:update", id),
  deleteMod: (id) => invoke("mods:delete", id),
  listModTrash: () => invoke("mods:trash"),
  restoreModTrash: (id) => invoke("mods:trash-restore", id),
  deleteModTrash: (id) => invoke("mods:trash-delete", id),
  updateLocalModMetadata: (id, input) =>
    invoke("mods:update-metadata", id, input),
  getDisplays: () => invoke("system:displays"),
  getNews: (options) => invoke("news:state", options),
  getPublishDraft: (id) => invoke("publish:draft", id),
  preparePublish: (input) => invoke("publish:prepare", input),
  commitPublish: (id) => invoke("publish:commit", id),
  cancelPublishPreparation: () => invoke("publish:cancel"),
  getPublishStatus: () => invoke("publish:status"),
  openWorkshopAgreement: () => invoke("publish:agreement"),
  getSteamState: () => invoke("steam:state"),
  getSteamMissingMods: () => invoke("steam-missing:state"),
  prepareSteamMissingMods: (input) => invoke("steam-missing:prepare", input),
  commitSteamMissingMods: (planId) => invoke("steam-missing:commit", planId),
  cancelSteamMissingMods: () => invoke("steam-missing:cancel"),
  connectSteam: () => invoke("steam:connect"),
  disconnectSteam: () => invoke("steam:disconnect"),
  browseWorkshop: (options) => invoke("steam:browse", options),
  subscribeWorkshop: (id) => invoke("steam:subscribe", id),
  unsubscribeWorkshop: (id) => invoke("steam:unsubscribe", id),
  downloadWorkshop: (id) => invoke("steam:download", id),
  openNews: (id) => invoke("news:open", id),
  openLink: (name) => invoke("links:open", name),
  exportDiagnostics: () => invoke("diagnostics:export"),
  // A renderer exception is shown to the user by the error boundary but used to
  // reach no record anywhere: a bug report had the sentence and nothing else.
  // One-way by design — the renderer must not be able to write arbitrary events.
  reportRendererError: (detail) => invoke("diagnostics:renderer-error", detail),
  copyText: (text) => invoke("system:copy-text", text),
  openSystemFolder: (key) => invoke("system:open-folder", key),
  getGameLogSummary: () => invoke("system:game-log-summary"),
  getRuntimeInfo: () => invoke("app:runtime"),
  openModFolder: (id) => invoke("mods:folder", id),
  openModPage: (id) => invoke("mods:page", id),
  getOfficialPlaysets: () => invoke("playsets:official"),
  importOfficialPlaysets: (ids) => invoke("playsets:import-official", ids),
  importPlayset: (text) => invoke("playsets:import-text", text),
  importPlaysetFile: () => invoke("playsets:import-file"),
  exportPlayset: (id) => invoke("playsets:export-data", id),
  exportPlaysetFile: (id) => invoke("playsets:export-file", id),
  minimize: () => invoke("window:minimize"),
  maximize: () => invoke("window:maximize"),
  close: () => invoke("window:close"),
});
