const mods = [
  {
    id: "demo-road",
    name: "The Road to 56",
    tags: ["扩展内容", "架空历史"],
    supportedVersion: "1.17.*",
    category: "total-conversion",
    source: "workshop",
  },
  {
    id: "demo-kaiser",
    name: "Kaiserreich",
    tags: ["架空历史", "全面转化"],
    supportedVersion: "1.17.*",
    category: "total-conversion",
    source: "workshop",
  },
  {
    id: "demo-state",
    name: "State Transfer Tool",
    tags: ["实用工具"],
    supportedVersion: "1.17.*",
    category: "mechanics",
    source: "workshop",
  },
  {
    id: "demo-color",
    name: "Coloured Buttons",
    tags: ["界面"],
    supportedVersion: "1.16.*",
    category: "translation",
    source: "workshop",
  },
  {
    id: "demo-music",
    name: "My Radio Collection",
    tags: ["音乐"],
    supportedVersion: "",
    category: "music",
    source: "local",
  },
].map((mod, index) => ({
  ...mod,
  available: true,
  canEdit: mod.source === "local",
  descriptorPath: "",
  contentPath: "",
  remoteId: mod.source === "workshop" ? String(10000 + index) : null,
  dependencies: [],
  missingDependencies: [],
  compatibility: mod.supportedVersion === "1.16.*" ? "different" : "compatible",
}));

const defaults = {
  schemaVersion: 3,
  activeGameInstanceId: "default",
  gameDirectory: "D:\\SteamLibrary\\steamapps\\common\\Hearts of Iron IV",
  launchMode: "normal",
  activePlaysetId: "default",
  gameOptions: {},
  modDisplayNames: {},
  disabledDlcIds: null,
  launcherPreferences: { closeOnLaunch: false, language: "zh-hans" },
  playsets: [
    {
      id: "default",
      name: "我的 1936",
      modIds: ["demo-road", "demo-state", "demo-color"],
    },
    { id: "vanilla", name: "原版战役", modIds: [] },
  ],
};

const dlcItems = [
  {
    id: "dlc/no_step_back.dlc",
    name: "No Step Back",
    category: "expansion",
    installed: true,
    enabled: true,
  },
  {
    id: "dlc/by_blood_alone.dlc",
    name: "By Blood Alone",
    category: "expansion",
    installed: true,
    enabled: true,
  },
  {
    id: "dlc/sabaton.dlc",
    name: "Sabaton Soundtrack",
    category: "music",
    installed: true,
    enabled: true,
  },
];
const optionLayout = [
  {
    category: "Graphics",
    settings: [
      {
        name: "display_mode",
        type: "radio",
        label: "显示模式",
        options: [
          { value: "fullscreen", label: "全屏" },
          { value: "borderless_fullscreen", label: "无边框全屏" },
          { value: "windowed", label: "窗口" },
        ],
      },
      { name: "display_index", type: "select", label: "显示器" },
      { name: "vsync", type: "toggle", label: "垂直同步" },
      { name: "fullscreen_resolution", type: "select", label: "全屏分辨率" },
      { name: "windowed_resolution", type: "select", label: "窗口分辨率" },
      { name: "refreshRate", type: "select", label: "刷新率" },
      {
        name: "renderer",
        type: "radio",
        label: "渲染器",
        options: [
          { value: "dx11", label: "DirectX 11" },
          { value: "dx9_compat", label: "DirectX 9" },
          { value: "opengl", label: "OpenGL" },
        ],
      },
    ],
  },
  {
    category: "System",
    settings: [
      {
        name: "language",
        type: "select",
        label: "游戏语言",
        options: [
          { value: "l_english", label: "English" },
          { value: "l_simp_chinese", label: "中文" },
        ],
      },
    ],
  },
];
const optionValues = {
  display_mode: "borderless_fullscreen",
  display_index: "0",
  vsync: true,
  fullscreen_resolution: "1920x1080",
  windowed_resolution: "1920x1080",
  refreshRate: "60",
  renderer: "dx11",
  language: "l_simp_chinese",
};

const instanceKeys = [
  "gameDirectory",
  "launchMode",
  "playsets",
  "activePlaysetId",
  "disabledDlcIds",
  "gameOptions",
  "modDisplayNames",
];
const instanceValues = (settings) =>
  Object.fromEntries(
    instanceKeys.map((key) => [key, structuredClone(settings[key])]),
  );

function normalize(settings) {
  const normalized = {
    ...defaults,
    ...settings,
    modDisplayNames: settings.modDisplayNames || {},
    playsets: settings.playsets.map((item) => {
      const modOrder = [
        ...new Set([...(item.modOrder || item.modIds), ...item.modIds]),
      ];
      return {
        ...item,
        modOrder,
        modIds: modOrder.filter((id) => item.modIds.includes(id)),
        disabledDlcIds: item.disabledDlcIds ?? null,
        modReferences: item.modReferences || [],
        unmappedDlcIds: item.unmappedDlcIds || [],
      };
    }),
  };
  const instances = settings.gameInstances?.length
    ? settings.gameInstances
    : [{ id: "default", name: "默认版本", isolated: false }];
  normalized.schemaVersion = 3;
  normalized.activeGameInstanceId = settings.activeGameInstanceId || "default";
  normalized.gameInstances = instances.map((instance) =>
    instance.id === normalized.activeGameInstanceId
      ? { ...instance, ...instanceValues(normalized) }
      : structuredClone(instance),
  );
  return normalized;
}

// Browser-preview scenes (roadmap-3 contract 8). P2 owns the launch-dock states; the
// later phases add their own scenes here.
const PREVIEW_SCENARIOS = new Set([
  "default",
  "launch-blocked",
  "running",
  "crashed",
  // Onboarding (features/onboarding.md 5): a fresh profile and one without a game.
  "onboarding-fresh",
  "onboarding-no-game",
  "workshop-waiting",
]);

function previewScenario() {
  if (typeof location === "undefined") return "default";
  const name =
    new URLSearchParams(location.search).get("scenario") || "default";
  return PREVIEW_SCENARIOS.has(name) ? name : "default";
}

export function createPreviewApi() {
  let settings = normalize(structuredClone(defaults));
  let performanceEnabled = true;
  const scenario = previewScenario();
  // First-run wizard fixtures: keep track of what the finish step asked for.
  const onboardingBindings = [];
  if (typeof window !== "undefined")
    window.__ironcladPreviewOnboarding = { bindings: onboardingBindings };
  // Drop-import fixtures: the browser preview simulates the main-process writes so
  // the UI script can check playset placement, undo and links.
  const dropDebug = { undoCalls: 0, playsetId: null, playsetSeq: 0 };
  if (typeof window !== "undefined") window.__ironcladPreviewDrop = dropDebug;
  let previewCampaigns = [];
  // 启动器下载 and 模组仓库 (docs/mod-repository.md 7): a signed-out account with a
  // small download library, and no repository folder yet.
  const previewDirect = {
    revision: 1,
    encryption: true,
    account: null,
    login: { state: "idle" },
    network: { country: "CN" },
    settings: {
      libraryRoot: "C:\\Users\\you\\AppData\\Roaming\\IRONCLAD\\workshop-library",
      defaultLibraryRoot:
        "C:\\Users\\you\\AppData\\Roaming\\IRONCLAD\\workshop-library",
      customLibrary: false,
      proxyMode: "system",
      proxyUrl: "",
      effectiveProxy: "",
      proxyNote: null,
      concurrency: 8,
    },
    library: {
      root: "C:\\Users\\you\\AppData\\Roaming\\IRONCLAD\\workshop-library",
      contentRoot:
        "C:\\Users\\you\\AppData\\Roaming\\IRONCLAD\\workshop-library\\394360",
      error: null,
      items: [
        {
          id: "2820469328",
          title: "Road to 56 Expanded",
          manifestId: "5512345678901234567",
          bytes: 734003200,
          update: null,
          downloading: false,
        },
        {
          id: "1521695605",
          title: "Kaiserreich",
          manifestId: "6612345678901234567",
          bytes: 1288490188,
          update: { manifestId: "6612345678901234999" },
          downloading: false,
        },
      ],
      bytes: 2022493388,
      checkedAt: null,
    },
    jobs: [],
    busy: false,
  };
  let previewRepository = { root: null, available: false };
  const directState = () => structuredClone(previewDirect);
  let previewOnboardingSteam = false;
  let previewOnboardingGame = false;
  try {
    performanceEnabled =
      localStorage.getItem("ironclad-preview-performance") !== "disabled";
  } catch {}
  const performanceSamples = Array.from({ length: 241 }, (_, index) => ({
    elapsedMs: index * 30000,
    cpuPercent:
      index === 0 ? null : 9 + index / 60 + 4 * Math.sin(index / 12) ** 2,
    memoryBytes: Math.round(
      (2.6 + index / 160 + 0.15 * Math.sin(index / 15)) * 1024 ** 3,
    ),
    privateMemoryBytes: Math.round(
      (3.5 + index / 130 + 0.2 * Math.sin(index / 16)) * 1024 ** 3,
    ),
  }));
  const performanceSession = {
    id: "preview-session",
    status: "completed",
    startedAt: "2026-10-29T10:20:00.000Z",
    endedAt: "2026-10-29T12:20:00.000Z",
    lastSampleAt: "2026-10-29T12:20:00.000Z",
    durationMs: 7200000,
    sampleCount: 1441,
    cpuAveragePercent: 13.2,
    cpuPeakPercent: 16.9,
    memoryAverageBytes: 3.35 * 1024 ** 3,
    memoryPeakBytes: Math.max(
      ...performanceSamples.map((point) => point.memoryBytes),
    ),
    privateMemoryAverageBytes: 4.4 * 1024 ** 3,
    privateMemoryPeakBytes: Math.max(
      ...performanceSamples.map((point) => point.privateMemoryBytes),
    ),
    gameVersion: "1.19.4.0",
    instanceId: "default",
    instanceName: "默认版本",
    playsetId: "default",
    playsetName: "示例战役 · 1939",
    modCount: 12,
    logicalCpuCount: 16,
    trendDownsampled: true,
    samplingGapCount: 0,
    samples: performanceSamples,
  };
  const performanceState = () => ({
    enabled: performanceEnabled,
    supported: true,
    intervalMs: 5000,
    notice: null,
    sessions: [{ ...performanceSession, samples: undefined }],
  });
  let removedMods = [];
  try {
    const saved = JSON.parse(localStorage.getItem("ironclad-preview"));
    if (
      saved?.playsets?.length &&
      saved.playsets.some((p) => p.id === saved.activePlaysetId)
    )
      settings = normalize(saved);
  } catch {
    /* The browser preview can always fall back to its sample data. */
  }
  try {
    const saved = JSON.parse(
      localStorage.getItem("ironclad-preview-mod-library"),
    );
    if (saved && typeof saved === "object") {
      if (Array.isArray(saved.removedMods)) removedMods = saved.removedMods;
    }
  } catch {
    /* These are browser-only sample aliases and simulated deletions. */
  }
  const saveLibrary = () => {
    try {
      localStorage.setItem(
        "ironclad-preview-mod-library",
        JSON.stringify({ removedMods }),
      );
    } catch {}
  };
  // Crash triage (contract 10.1): a browser-side session so the page and the dock can
  // be walked through without the desktop main process.
  let previewTriage = null;
  const triageGroups = () => {
    const playset =
      settings.playsets.find((item) => item.id === settings.activePlaysetId) ||
      settings.playsets[0];
    const enabled = mods.filter(
      (mod) => mod.available && (playset?.modIds || []).includes(mod.id),
    );
    return enabled.map((mod, index) => ({
      id: "group-" + index,
      modIds: [mod.id],
    }));
  };
  const currentRound = (session) => {
    let alive = session.groups.map((group) => group.id);
    let done = false;
    for (const answer of session.history) {
      if (done) break;
      if (alive.length === 1) done = true;
      else {
        const first = Math.ceil(alive.length / 2);
        alive = answer.crashed ? alive.slice(0, first) : alive.slice(first);
        if (alive.length === 1 && first === 1 && answer.crashed) done = true;
      }
    }
    return { round: session.history.length + (done ? 0 : 1), done };
  };

  const previewMod = (id) => {
    const mod = mods.find((item) => item.id === id);
    if (!mod) throw new Error("未找到此模组，请刷新后重试。");
    return mod;
  };
  const getState = async () =>
    withScenario({
      settings: structuredClone(settings),
      mods: mods
        .filter(
          (mod) =>
            settings.activeGameInstanceId === "default" ||
            mod.source === "workshop",
        )
        .filter(
          (mod) =>
            !removedMods.includes(mod.id) ||
            settings.playsets.some((playset) =>
              (playset.modOrder || playset.modIds).includes(mod.id),
            ),
        )
        .map((mod) => ({
          ...mod,
          originalName: mod.name,
          name: settings.modDisplayNames[mod.id]?.name || mod.name,
          displayNameKind: settings.modDisplayNames[mod.id]?.kind || null,
          available: !removedMods.includes(mod.id),
          canDeleteLocal:
            mod.source === "local" && !removedMods.includes(mod.id),
          canDelete: mod.source !== "local" || !removedMods.includes(mod.id),
        })),
      game: {
        found: true,
        directory: settings.gameDirectory,
        executable: "",
        version: "1.17.1",
      },
      paths: {
        userData:
          settings.activeGameInstanceId === "default"
            ? "示例文档目录 / Hearts of Iron IV"
            : "示例独立目录 / " + settings.activeGameInstanceId + "/user-data",
        localMods: "示例文档目录 / Hearts of Iron IV / mod",
        gameLogs: "示例文档目录 / Hearts of Iron IV / logs",
        workshopContent: "D:/SteamLibrary/steamapps/workshop/content/394360",
        settings: "浏览器预览本地存储",
      },
      warnings: [],
      launchStatus: { running: false, pid: null, lastExitCode: null },
      launchBlockedReason: "",
      continueGame: {
        available: settings.activeGameInstanceId === "default",
        title: "示例战役 · 1939",
        filename: "demo.hoi4",
        remote: false,
        reason:
          settings.activeGameInstanceId === "default"
            ? ""
            : "没有可继续的存档。",
      },
      dlc: { items: dlcItems, disabledIds: [], warnings: [] },
      gameOptions: {
        layout: optionLayout,
        values: { ...optionValues, ...settings.gameOptions },
        persistedValues: optionValues,
        pending: settings.gameOptions,
        warnings: [],
      },
    });
  // Scene overrides live in one place so the sample data stays single-sourced.
  function withScenario(state) {
    if (scenario === "onboarding-fresh") {
      state.settings.launcherPreferences = {
        ...state.settings.launcherPreferences,
        onboardingCompleted: false,
      };
    } else if (scenario === "onboarding-no-game") {
      state.settings.launcherPreferences = {
        ...state.settings.launcherPreferences,
        onboardingCompleted: false,
      };
      if (!previewOnboardingGame)
        state.game = { found: false, directory: null, version: null };
    }
    if (scenario === "launch-blocked") {
      state.mods = state.mods.map((mod) =>
        mod.id === "demo-state" ? { ...mod, available: false } : mod,
      );
    } else if (scenario === "workshop-waiting") {
      state.settings.playsets = state.settings.playsets.map((playset) =>
        playset.id === state.settings.activePlaysetId
          ? {
              ...playset,
              modOrder: [
                ...new Set([
                  ...(playset.modOrder || playset.modIds || []),
                  "workshop:9001",
                ]),
              ],
              modIds: [
                ...new Set([...(playset.modIds || []), "workshop:9001"]),
              ],
            }
          : playset,
      );
      state.mods = [
        ...state.mods,
        {
          id: "workshop:9001",
          name: "下载中的模组",
          source: "workshop",
          supportedVersion: "1.17.*",
          category: "mechanics",
          available: true,
          compatibility: "compatible",
        },
      ];
    } else if (scenario === "running") {
      state.launchStatus = {
        running: true,
        pid: 4242,
        startedAt: Date.now() - 42 * 60 * 1000,
        lastExitCode: null,
      };
    } else if (scenario === "crashed") {
      state.launchStatus = {
        running: false,
        pid: null,
        startedAt: Date.now() - 47 * 60 * 1000,
        lastExitCode: 0xc0000005,
      };
    }
    return state;
  }
  const saveSettings = async (patch) => {
    if (window.__ironcladPreviewOnboarding?.failSave)
      throw new Error("模拟保存失败");
    settings = normalize({ ...settings, ...patch });
    try {
      localStorage.setItem("ironclad-preview", JSON.stringify(settings));
    } catch {}
    return structuredClone(settings);
  };
  return {
    getState,
    scanModCoverage: async () => {
      throw new Error("请在桌面启动器中检查实际 Mod 文件。");
    },
    getModCoverageProgress: async () => ({
      busy: false,
      canCancel: false,
      index: 0,
      total: 0,
    }),
    cancelModCoverage: async () => false,
    getPlaysetSnapshots: async () => ({
      snapshots: [],
      notices: [],
      retainedDirectories: [],
    }),
    getPlaysetSnapshotProgress: async () => ({
      busy: false,
      canCancel: false,
      progress: null,
    }),
    createPlaysetSnapshot: async () => {
      throw new Error("请在桌面启动器中保存实际 Mod 文件。");
    },
    getCampaigns: async () => ({
      campaigns: structuredClone(previewCampaigns),
      notices: [],
    }),
    planCampaignFreeze: async () => ({ mods: [], modCount: 0, bytes: 0 }),
    freezeCampaign: async () => {
      throw new Error("请在桌面启动器中冻结战役。");
    },
    getCampaignFreezeProgress: async () => ({
      running: false,
      done: 0,
      total: 0,
      currentName: "",
      bytesDone: 0,
      bytesTotal: 0,
    }),
    cancelCampaignFreeze: async () => true,
    unfreezeCampaign: async () => {
      throw new Error("请在桌面启动器中解除冻结。");
    },
    getCampaignLog: async () => ({
      entries: [],
      nextNote: null,
      gameDate: null,
    }),
    setCampaignNextNote: async () => null,
    discoverCampaigns: async () => ({ items: [], total: 0 }),
    prepareCampaignContinue: async () => ({
      playsetId: null,
      created: false,
      previousPlaysetId: null,
      skippedNames: [],
      gameVersion: null,
    }),
    bindCampaignFile: async ({ filename, name }) => {
      onboardingBindings.push({ filename, name });
      return { id: "preview-campaign-" + onboardingBindings.length, filename };
    },
    dismissCampaignSaves: async () => ({ dismissed: [] }),
    reviewContinueCampaign: async () => null,
    bindCampaign: async () => {
      throw new Error("请在桌面启动器中选择和绑定本地存档。");
    },
    getCampaignProgress: async () => ({ busy: false, progress: null }),
    cancelCampaignCheck: async () => true,
    getGamePerformance: async () => structuredClone(performanceState()),
    getGamePerformanceSession: async (id) =>
      id === performanceSession.id ? structuredClone(performanceSession) : null,
    setGamePerformanceNotes: async (id, notes) => {
      if (id !== performanceSession.id)
        throw new Error("统计记录不存在或无法读取。");
      performanceSession.notes = String(notes).slice(0, 4000);
      return structuredClone(performanceSession);
    },
    compareGamePerformance: async (beforeId, afterId) => ({
      beforeId,
      afterId,
      available: false,
      changes: [],
      notice: "此统计记录未保存完整启动配置，无法比较配置。",
    }),
    setGamePerformanceEnabled: async (enabled) => {
      performanceEnabled = enabled === true;
      try {
        localStorage.setItem(
          "ironclad-preview-performance",
          enabled ? "enabled" : "disabled",
        );
      } catch {}
      return structuredClone(performanceState());
    },
    setModDisplayName: async ({ modId, name, kind }) => {
      previewMod(modId);
      if (
        typeof name !== "string" ||
        !name.trim() ||
        name.trim().length > 128 ||
        /[\0-\x1f]/.test(name) ||
        !["custom", "translated"].includes(kind)
      )
        throw new Error("模组显示名称须为 1 至 128 个字符。");
      await saveSettings({
        modDisplayNames: {
          ...settings.modDisplayNames,
          [modId]: { name: name.trim(), kind },
        },
      });
      return getState();
    },
    resetModDisplayName: async (modId) => {
      previewMod(modId);
      const names = { ...settings.modDisplayNames };
      delete names[modId];
      await saveSettings({ modDisplayNames: names });
      return getState();
    },
    getLocalizedModName: async (modId) => {
      previewMod(modId);
      return { name: null };
    },
    updateMod: async (modId) => {
      const mod = previewMod(modId);
      if (mod.source === "local")
        throw new Error("本地模组没有可请求的在线更新。");
      removedMods = removedMods.filter((id) => id !== modId);
      saveLibrary();
      return { state: await getState() };
    },
    deleteMod: async (modId) => {
      previewMod(modId);
      removedMods = [...new Set([...removedMods, modId])];
      await saveSettings({
        playsets: settings.playsets.map((playset) => ({
          ...playset,
          modIds: playset.modIds.filter((id) => id !== modId),
          modOrder: playset.modOrder.filter((id) => id !== modId),
          modReferences: playset.modReferences.filter(
            (reference) => reference.id !== modId,
          ),
        })),
      });
      saveLibrary();
      return { state: await getState() };
    },
    copyText: async (text) => {
      if (globalThis.navigator?.clipboard?.writeText)
        await navigator.clipboard.writeText(text);
      return true;
    },
    openModFolder: async (modId) => {
      previewMod(modId);
      return true;
    },
    openModPage: async (modId) => {
      previewMod(modId);
      return true;
    },
    createGameInstance: async ({ name }) => {
      if (typeof name !== "string" || !name.trim() || name.trim().length > 128)
        throw new Error("版本实例名称须为 1 至 128 个字符。");
      if (settings.gameInstances.length >= 50)
        throw new Error("请保留 1 至 50 个版本实例。");
      const id = crypto.randomUUID();
      const next = {
        id,
        name: name.trim(),
        isolated: true,
        gameDirectory: "示例安装目录 / " + id,
        launchMode: "normal",
        playsets: [{ id: "default", name: "默认预设", modIds: [] }],
        activePlaysetId: "default",
        disabledDlcIds: null,
        gameOptions: {},
        modDisplayNames: {},
      };
      await saveSettings({
        ...instanceValues(next),
        activeGameInstanceId: id,
        gameInstances: [...settings.gameInstances, next],
      });
      return getState();
    },
    switchGameInstance: async (id) => {
      const next = settings.gameInstances.find(
        (instance) => instance.id === id,
      );
      if (!next) throw new Error("当前版本实例不存在。");
      await saveSettings({ ...instanceValues(next), activeGameInstanceId: id });
      return getState();
    },
    renameGameInstance: async ({ id, name }) => {
      if (typeof name !== "string" || !name.trim() || name.trim().length > 128)
        throw new Error("版本实例名称须为 1 至 128 个字符。");
      if (!settings.gameInstances.some((instance) => instance.id === id))
        throw new Error("当前版本实例不存在。");
      await saveSettings({
        gameInstances: settings.gameInstances.map((instance) =>
          instance.id === id ? { ...instance, name: name.trim() } : instance,
        ),
      });
      return getState();
    },
    removeGameInstance: async (id) => {
      if (id === "default") throw new Error("默认版本实例不能移除。");
      if (!settings.gameInstances.some((instance) => instance.id === id))
        throw new Error("当前版本实例不存在。");
      const next = settings.gameInstances.find(
        (instance) => instance.id === "default",
      );
      await saveSettings({
        ...(settings.activeGameInstanceId === id
          ? { ...instanceValues(next), activeGameInstanceId: "default" }
          : {}),
        gameInstances: settings.gameInstances.filter(
          (instance) => instance.id !== id,
        ),
      });
      return getState();
    },
    getNews: async () => ({
      items: [],
      source: "unavailable",
      error: "界面预览不请求在线新闻；桌面版会读取真实 HOI4 官方公告。",
      fetchedAt: null,
    }),
    openLink: async () => {
      throw new Error("请在桌面版中打开外部链接。");
    },
    openSystemFolder: async () => {
      throw new Error("请在桌面版中打开目录。");
    },
    getGameLogSummary: async () => ({
      latest: { name: "error.log", modifiedAt: Date.now() - 3600 * 1000 },
    }),
    getRuntimeInfo: async () => ({
      packaged: false,
      platform: "browser",
      version: "preview",
      workArea: { width: 1320, height: 900 },
    }),
    exportDiagnostics: async () => {
      throw new Error("请在桌面版中导出诊断文件。");
    },
    getCachePlan: async () => ({
      targets: [
        {
          id: "shadercache",
          label: "着色器缓存",
          path: "示例路径",
          exists: true,
          containsUserContent: false,
          selectedByDefault: true,
        },
        {
          id: "mod",
          label: "模组描述文件",
          path: "示例路径",
          exists: true,
          containsUserContent: true,
          selectedByDefault: false,
        },
      ],
      warnings: ["这是界面预览，不会修改任何游戏文件。"],
    }),
    listCacheBackups: async () => [],
    clearCache: async () => {
      throw new Error("请在桌面版中管理游戏缓存。");
    },
    restoreCacheBackup: async () => {
      throw new Error("请在桌面版中恢复游戏缓存。");
    },
    detectGame: getState,
    getModThumbnail: async () => null,
    getSteamMissingMods: async () => ({ job: null, plan: null }),
    prepareSteamMissingMods: async () => {
      throw new Error("请在桌面版中连接 Steam 后处理缺失模组。");
    },
    commitSteamMissingMods: async () => {
      throw new Error("界面预览不能修改 Steam 订阅或请求下载。");
    },
    cancelSteamMissingMods: async () => null,
    getPublishDraft: async (id) => {
      const mod = mods.find((item) => item.id === id);
      return {
        metadata: { ...mod, description: "这是界面预览，不会发布任何内容。" },
        existingItemId: null,
        lastJob: null,
      };
    },
    cancelPublishPreparation: async () => true,
    preparePublish: async () => {
      throw new Error("请在桌面版中准备发布内容。");
    },
    commitPublish: async () => {
      throw new Error("界面预览不能发布模组。");
    },
    getPublishStatus: async () => null,
    getSteamState: async () =>
      scenario === "workshop-waiting"
        ? {
            connected: true,
            account: { name: "you", steamId: "76561198000000000" },
            items: [
              {
                id: "9001",
                name: "下载中的模组",
                downloading: true,
                downloadedBytes: 42,
                totalBytes: 100,
              },
            ],
          }
        : previewOnboardingSteam
          ? {
              connected: true,
              account: { name: "you", steamId: "76561198000000000" },
              items: [],
            }
          : { connected: false, account: null, items: [] },
    connectSteam: async () => {
      if (scenario === "onboarding-no-game") {
        previewOnboardingSteam = true;
        return {
          connected: true,
          account: { name: "you", steamId: "76561198000000000" },
          items: [],
        };
      }
      throw new Error("当前为界面预览，请在桌面版中连接 Steam。");
    },
    disconnectSteam: async () => ({
      connected: false,
      account: null,
      items: [],
    }),
    getDirectState: async () => directState(),
    probeDirectNetwork: async () => directState().network,
    startDirectLogin: async () => {
      throw new Error("当前为界面预览，请在桌面版中登录 Steam 账号。");
    },
    submitDirectLoginCode: async () => directState(),
    cancelDirectLogin: async () => directState(),
    logoutDirect: async () => {
      previewDirect.account = null;
      previewDirect.revision++;
      return directState();
    },
    lookupDirectItems: async () => {
      throw new Error("当前为界面预览，请在桌面版中查找创意工坊物品。");
    },
    downloadDirectItems: async () => {
      throw new Error("界面预览不能下载模组。");
    },
    cancelDirectDownload: async () => directState(),
    clearDirectJobs: async () => directState(),
    checkDirectUpdates: async () => directState(),
    removeDirectItems: async () => {
      throw new Error("界面预览不能修改下载库。");
    },
    setDirectSettings: async (input = {}) => {
      if (input.proxyMode) previewDirect.settings.proxyMode = input.proxyMode;
      if (input.proxyUrl !== undefined)
        previewDirect.settings.proxyUrl = input.proxyUrl.trim();
      if (input.concurrency) previewDirect.settings.concurrency = input.concurrency;
      previewDirect.revision++;
      return directState();
    },
    chooseDirectLibrary: async () => null,
    resetDirectLibrary: async () => directState(),
    openDirectLibrary: async () => true,
    getModRepository: async () => ({ ...previewRepository, adoption: null }),
    chooseModRepository: async () => {
      previewRepository = { root: "D:\\HOI4 Mods\\仓库", available: true };
      return { ...previewRepository };
    },
    clearModRepository: async () => {
      previewRepository = { root: null, available: false };
      return { ...previewRepository };
    },
    openModRepository: async () => true,
    adoptMods: async () => {
      throw new Error("界面预览不能收入仓库。");
    },
    createLocalMod: async () => {
      throw new Error("当前为界面预览，请在桌面版中创建本地模组。");
    },
    getLocalModMetadata: async () => {
      throw new Error("请在桌面版中读取本地模组资料。");
    },
    updateLocalModMetadata: async () => {
      throw new Error("请在桌面版中编辑本地模组资料。");
    },
    saveSettings,
    getLaunchStatus: async () => ({ running: false, pid: null }),
    // Preview has no launch history; the changes view stays on "游戏已就绪".
    getLaunchRecords: async () => [],
    getLaunchChanges: async () => ({ baseline: null }),
    getDisplays: async () => [
      {
        index: 0,
        name: "示例显示器",
        primary: true,
        currentResolution: "1920x1080",
        currentRefreshRate: 60,
        resolutions: ["1280x720", "1920x1080", "2560x1440"],
        refreshRatesByResolution: {
          "1920x1080": [60, 144],
          "1280x720": [60],
          "2560x1440": [60],
        },
      },
    ],
    getOfficialPlaysets: async () => ({
      playsets: [
        {
          sourceId: "official-demo",
          name: "官方预设（示例）",
          isActive: true,
          modOrder: ["demo-road", "demo-state"],
          modIds: ["demo-road"],
          disabledDlcIds: ["dlc/sabaton.dlc"],
          modReferences: [],
        },
      ],
      warnings: ["当前为界面预览，下面显示的是示例预设。"],
    }),
    importOfficialPlaysets: async (ids) => {
      if (window.__ironcladPreviewOnboarding?.failImport)
        throw new Error("模拟导入失败");
      if (!ids.includes("official-demo")) throw new Error("请选择示例预设。");
      const playset = {
        id: crypto.randomUUID(),
        name: "官方预设（示例）",
        origin: "paradox:official-demo",
        modOrder: ["demo-road", "demo-state"],
        modIds: ["demo-road"],
        disabledDlcIds: ["dlc/sabaton.dlc"],
      };
      await saveSettings({
        playsets: [...settings.playsets, playset],
        activePlaysetId: playset.id,
      });
      return { state: await getState(), importedCount: 1, warnings: [] };
    },
    importPlayset: async (text) => {
      const parsed = JSON.parse(text);
      if (
        parsed.game !== "hoi4" ||
        !parsed.name?.trim() ||
        !Array.isArray(parsed.mods)
      )
        throw new Error("请选择 HOI4 官方格式预设 JSON。");
      const refs = parsed.mods
        .sort((a, b) => a.position - b.position)
        .map((item) => {
          const remoteId = item.steamId || item.pdxId;
          if (!remoteId || typeof item.enabled !== "boolean")
            throw new Error("模组数据无效。");
          const source = item.steamId ? "workshop" : "pdx";
          return {
            id:
              mods.find(
                (mod) => mod.remoteId === remoteId && mod.source === source,
              )?.id || `${source}:${remoteId}`,
            name: item.displayName,
            source,
            remoteId,
            enabled: item.enabled,
          };
        });
      const playset = {
        id: crypto.randomUUID(),
        name: parsed.name,
        modOrder: refs.map((ref) => ref.id),
        modIds: refs.filter((ref) => ref.enabled).map((ref) => ref.id),
        modReferences: refs,
      };
      await saveSettings({
        playsets: [...settings.playsets, playset],
        activePlaysetId: playset.id,
      });
      return getState();
    },
    exportPlayset: async (id) => {
      const playset = settings.playsets.find((item) => item.id === id);
      const omittedLocalMods = [];
      const entries = playset.modOrder
        .map((key, position) => {
          const mod =
            mods.find((item) => item.id === key) ||
            playset.modReferences.find((item) => item.id === key);
          if (mod.source === "local") {
            omittedLocalMods.push({ id: key, name: mod.name });
            return null;
          }
          return {
            displayName: mod.name,
            [mod.source === "workshop" ? "steamId" : "pdxId"]: mod.remoteId,
            position,
            enabled: playset.modIds.includes(key),
          };
        })
        .filter(Boolean);
      return {
        document: { game: "hoi4", name: playset.name, mods: entries },
        omittedLocalMods,
      };
    },
    importPlaysetFile: async () => {
      throw new Error("请在桌面版中选择预设文件。");
    },
    exportPlaysetFile: async () => {
      throw new Error("请在桌面版中保存预设文件，或复制 JSON。");
    },
    selectGameDirectory: async () => {
      if (scenario === "onboarding-fresh" || scenario === "onboarding-no-game") {
        previewOnboardingGame = true;
        await saveSettings({ gameDirectory: "D:\Games\HOI4 Preview" });
        return getState();
      }
      throw new Error("当前为界面预览，请在桌面版中选择游戏目录。");
    },
    getOnboardingSnapshot: async () => {
      // Reuse the scenario-aware state so the no-game scene really has no game.
      const state = await getState();
      const fresh = scenario === "onboarding-fresh";
      const noGame = scenario === "onboarding-no-game";
      const steamConnected = fresh || (noGame && previewOnboardingSteam);
      return {
        game: {
          found: Boolean(state.game?.found),
          directory: state.game?.directory || null,
          version: state.game?.version || null,
          source: "steam",
        },
        userData: {
          path: state.paths?.userData || "",
          saveCount: fresh ? 2 : 0,
          descriptorCount: (state.mods || []).length,
        },
        otherInstalls: fresh
          ? [
              {
                directory:
                  "D:\\SteamLibraryOlder\\steamapps\\common\\Hearts of Iron IV",
                version: "1.14.10",
              },
            ]
          : [],
        steam: {
          connected: steamConnected,
          account: steamConnected ? "you" : null,
          subscribedCount: steamConnected
            ? (state.mods || []).filter((mod) => mod.source === "workshop")
                .length
            : 0,
          olderVersionCount: steamConnected ? 1 : 0,
        },
        official: fresh
          ? {
              found: true,
              playsets: [
                {
                  id: "official-demo",
                  name: "官方示例",
                  modCount: 3,
                  importableCount: 2,
                  pdxCount: 1,
                  lastUsedAt: "2026-11-20",
                },
              ],
            }
          : { found: false, playsets: [] },
        recentSaves: fresh
          ? [
              { filename: "铁人.hoi4", modifiedAt: "2026-12-01T10:00:00Z" },
              { filename: "autosave.hoi4", modifiedAt: "2026-12-02T10:00:00Z" },
            ]
          : [],
      };
    },
    onDesktopNavigate: () => () => undefined,
    getDroppedFilePath: (file) => "preview://" + (file?.name || "file"),
    inspectDrop: async (path) => {
      const name = String(path || "").replace(/^preview:\/\//, "");
      const lower = name.toLowerCase();
      // The UI script uses this to close the loading dialog before the reply lands.
      if (lower.includes("slow"))
        await new Promise((resolve) => setTimeout(resolve, 600));
      if (lower.endsWith(".zip"))
        return {
          token: "preview-zip",
          kind: "project",
          file: { name, size: 2048, isDirectory: false },
          project: {
            descriptorFound: true,
            descriptorAtRoot: true,
            name: name.replace(/\.zip$/i, ""),
            supportedVersion: "1.19",
            gameVersion: "1.19.4",
            references: [{ name: "Kaiserreich", inLibrary: true }],
            replacePaths: [],
            fileCount: 42,
            topDirectory: "mod",
            insertAfter: { modId: "demo-road", name: "The Road to 56" },
            limitError: null,
            unsafeError: null,
            insideDirectory: false,
          },
        };
      if (lower.endsWith(".json"))
        return {
          token: "preview-json",
          kind: "playset",
          file: { name, size: 1024, isDirectory: false },
          playset: {
            format: "ironclad",
            name: name.replace(/\.json$/i, ""),
            mods: {
              total: 3,
              installed: 2,
              missing: [{ name: "未订阅的模组" }],
            },
            pdx: 0,
            dlc: { required: 0, missing: [] },
          },
        };
      if (lower.endsWith(".hoi4")) {
        const existing = lower.includes("existing");
        if (existing) {
          previewCampaigns = [
            {
              id: "campaign-existing",
              name: "旧战役",
              filename: "existing.hoi4",
              country: "CHI",
              gameDate: "1936.1.1",
              notes: "",
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
              environment: {
                playset: {
                  id: settings.activePlaysetId,
                  name:
                    settings.playsets.find(
                      (item) => item.id === settings.activePlaysetId,
                    )?.name || "",
                },
                gameVersion: "1.19.4",
              },
              playtime: { totalMs: 0, lastPlayedAt: null },
              comparison: [],
              status: { kind: "new" },
              available: true,
              history: [],
              backups: [],
              instanceId: "default",
              userData: "示例文档目录 / Hearts of Iron IV",
            },
          ];
        }
        return {
          token: "preview-save",
          kind: "save",
          file: { name, size: 4096, isDirectory: false },
          save: {
            header: {
              player: "CHI",
              date: "1936.1.1",
              version: "1.19.4",
              modNames: [],
            },
            insideSaveGames: false,
            renamedTo: "China_1.hoi4",
            existingCampaign: existing
              ? { id: "campaign-existing", name: "旧战役" }
              : null,
          },
        };
      }
      throw new Error("不能导入这种文件。");
    },
    commitDrop: async (input) => {
      if (input?.token === "preview-save") {
        const campaign = {
          id: "campaign-preview",
          name: input.name?.trim() || "预览战役",
          filename: "China.hoi4",
          country: "CHI",
          gameDate: "1936.1.1",
          notes: "",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          environment: {
            playset: {
              id: settings.activePlaysetId,
              name:
                settings.playsets.find(
                  (item) => item.id === settings.activePlaysetId,
                )?.name || "",
            },
            gameVersion: "1.19.4",
          },
          playtime: { totalMs: 0, lastPlayedAt: null },
          comparison: [],
          status: { kind: "new" },
          available: true,
          history: [],
          backups: [],
          instanceId: "default",
          userData: "示例文档目录 / Hearts of Iron IV",
        };
        previewCampaigns = [campaign];
        return {
          kind: "save",
          campaignId: campaign.id,
          undoToken: "undo-preview",
        };
      }
      if (input?.token === "preview-json") {
        const playset = {
          id: "playset-preview-" + (dropDebug.playsetSeq += 1),
          name: input.name?.trim() || "导入的播放集",
          modOrder: [],
          modIds: [],
        };
        await saveSettings({
          playsets: [...settings.playsets, playset],
          activePlaysetId: playset.id,
        });
        dropDebug.playsetId = playset.id;
        return {
          kind: "playset",
          playsetId: playset.id,
          undoToken: "undo-preview",
        };
      }
      return {
        kind: "project",
        projectId: "project-preview",
        modId: "local:ironclad_project_preview.mod",
        undoToken: "undo-preview",
      };
    },
    undoDrop: async () => {
      dropDebug.undoCalls += 1;
      return { ok: true };
    },
    launchGame: async () => {
      throw new Error("当前为界面预览，请打开桌面版启动游戏。");
    },
  };
}
