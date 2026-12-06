# Roadmap 3 P5 残留清理证据

日期：2026-12-06。范围：`electron`、`src`、`scripts`、`tests`、`index.html` 中的 `pdx|paradox` 命中（大小写不敏感）。

结论：P5 已知的 16.4 删除项已清干净；剩余命中全部属于合同 16.3 允许的旧来源/旧数据兼容、游戏用户目录与游戏自身设置文件名、官方新闻来源、历史注释，或验证这些兼容行为的测试与旧文案翻译。未编辑 `docs/roadmap-3.md`。

## 1. grep 统计

命令：

```bash
grep -rniE "pdx|paradox" electron src scripts tests index.html
```

| 时间点 | 总命中 | 非 locale 命中 | locale 命中 |
| --- | ---: | ---: | ---: |
| 清理前 | 1638 | 371 | 1267 |
| 清理后 | 1603 | 314 | 1289 |

非 locale 命中减少 57 行。locale 增加 22 行，是因为新增了仍被引用的 `Paradox（旧）` 与 `Paradox 上游已不支持。` 两条文案 × 11 个语言文件；没有新增 PDX 平台界面。

原始列表：

- 清理前：`test-results/roadmap-3/p5/pdx-grep-before.txt`
- 清理后：`test-results/roadmap-3/p5/pdx-grep-final.txt`
- 每个文件的剩余行号：`test-results/roadmap-3/p5/lines-by-file.txt`

## 2. 删除与修改

### 2.1 删除

| 文件 | 原因 |
| --- | --- |
| `scripts/check-relocation-volumes.cjs` | 仍 `require("../electron/pdx-install.cjs")`，模块已删除，脚本一跑即崩；`grep -rn "check-relocation-volumes" .` 与 `package.json` 均无引用 |
| `src/catalog-search.mjs`、`tests/catalog-search.test.cjs` | 只服务已删除的 Paradox 目录搜索框，应用内已无调用者 |
| `src/catalog-card.mjs`、`tests/catalog-card.test.cjs` | 只服务已删除的 Paradox 目录卡片下载状态，应用内已无调用者 |
| `scripts/zip-fixture.cjs` 的 `createZipFixture` | 唯一调用者是已删除的 `check-relocation-volumes.cjs`；其 PDX 假 HTTP 不再需要。保留仍被覆盖/快照/项目测试使用的 `zipFixture` |
| `index.html` CSP 的 `https://modscontent.paradox-interactive.com` | 合同 16.4 明确要求删除 |

### 2.2 清理的 dead code / dead fixture

| 文件 | 改动 |
| --- | --- |
| `electron/mod-project-upstream.cjs` | 删除 `verifyManagedProjectSource`、`cleanDownload`、`content`/`account` 注入、`authorization` 参数与 `provider: "pdx"` 检查/下载分支；旧 `pdx` 上游引用只保留“可读但不支持”，`check`/`start` 返回 `Paradox 上游已不支持。`；`sourceForMod` 只为 Steam 建立上游引用 |
| `electron/mod-project-controller.cjs` | 删除 `verifyOriginal` 与下载身份参数；链接非 Steam 来源改为 `请选择 Steam 来源模组。` |
| `electron/main.cjs` | 删除注入项目上游的 `verifyOriginal` 占位 |
| `src/ModProjects.jsx` | 删除“下载身份 / 使用当前 Paradox 账号”下拉与参数；旧 `pdx` 上游项目显示 `Paradox（旧）` 和 `Paradox 上游已不支持。`，检查/获取按钮禁用；来源筛选只保留 Steam |
| `src/ModContextMenu.jsx` | 旧 `pdx` 模组禁用“创建二改项目”；删除不可达的“卸载受管 PDX 安装”删除说明 |
| `src/PlaysetWorkspace.jsx` | 删除 `pdx` 来源筛选页签（合同 16.1：旧来源只出现在“全部”）；来源标签改为 `Paradox（旧）` |
| `src/pages/mods/ModsPage.jsx`、`src/app/overlays.jsx` | 旧 `pdx` 来源标签改为 `Paradox（旧）` |
| `src/preview.js` | 删除 `getAccount`/`login`/`logout`/`cancelLogin`/`searchModCatalog` 示例接口 |
| `src/styles/legacy-05.css` | 删除 `.pdx-downloads`、`.pdx-managed`、`.pdx-installed-row`、`.pdx-validation`、`.pdx-storage` 与已无使用的 `.download-limit`；保留 Steam Missing 仍在用的 `.download-job*` |
| `scripts/test-diagnostics-ui.mjs` | 删除 `pdx-storage:state`、`pdx:state`、`pdx:subscriptions`、`pdx-publish:draft`、`pdx-publish:cancel`、`catalog:search`、`account:state` 分支及只被这些分支使用的错误节点 |
| `scripts/test-dlc-search-clear-ui.mjs`、`scripts/test-snapshot-phase-ui.mjs` | 删除 `getPdxStorageState`/`getPdxSubscriptions`/`getPdxDownloads*`/`searchModCatalog`/`getAccount` 死分支与 API 列表项 |
| `scripts/test-i18n-ui.mjs` | 删除 `searchModCatalog`/`getAccount` 假件；截图名 `pdx` 改为 `discover` |
| `scripts/test-mod-projects-desktop.cjs`、`scripts/test-workflows-desktop.cjs` | 删除 `pdx-storage:state` 假 IPC |
| 其余 UI 脚本（`test-campaign-instances-ui`、`test-changes-ui`、`test-coverage-rescan-ui`、`test-deps-ui`、`test-dlc-empty-ui`、`test-game-detect-ui`、`test-game-instances-ui`、`test-launcher-updates-ui`、`test-mod-context-menu-ui`、`test-mod-library-empty-ui`、`test-performance-notes-ui`、`test-playset-delete-ui`、`test-playset-import-ui`、`test-playset-names-ui`、`test-project-delete-ui`、`test-snapshot-discard-ui`、`test-undo-ui`、`test-steam-missing-ui`、`test-workshop-ui`） | 删除已不存在的 `searchModCatalog` / `getAccount` 假件与 API 列表项 |
| `tests/main-migration.test.cjs` | 删除已删除模块的 `pdx-*`/`account-service` 假模块、relocation/downloads 假服务、`downloads.*` 断言与 `provider: "pdx"` 假上游；保留 `pdx:123` 只读删除测试 |
| `tests/publish-service.test.cjs` | 删除未使用的 `pdxFixture`（`provider: "pdx"`） |
| `tests/mod-project-integration.test.cjs` | 删除上游的 `storageDirectory` 传参；新增“旧 Paradox 上游记录可读但不再跟进”用例 |
| `src/library-empty.mjs`、`src/polling.mjs` | 注释里的已删除 PDX 页签/轮询通道改为中性描述 |

## 3. 剩余命中逐文件分类

分类：

- **A 旧来源扫描/显示兼容**：合同 16.3，已安装 Paradox 模组只读保留。
- **B 旧设置/旧上游记录兼容**：合同 16.3、16.4，旧数据可读，不再跟进。
- **C 游戏用户目录/游戏自身设置文件名**：`Paradox Interactive` 文档目录、`pdx_settings.txt/json` 是 HOI4 游戏或官方启动器数据，不是 PDX Mods 平台。
- **D 官方新闻/社区来源**：新闻服务允许的 paradoxinteractive.com / forum.paradoxplaza.com。
- **E 历史注释/文档说明**：解释删除或改名历史，不参与运行。
- **F 测试夹具**：只验证上述 A/B/C/D 行为。
- **G 旧文案翻译**：见第 4 节。

### 3.1 electron

| 文件 | 行 | 分类 | 理由 |
| --- | --- | --- | --- |
| `electron/campaigns.cjs` | 712 | A | 战役基准比较保留旧 `pdx` 来源成员 |
| `electron/drop-import.cjs` | 226, 229, 240 | A | 合同 12.2 的 `playset.mods.pdx` 计数元数据；只识别、不下载 |
| `electron/game-support.cjs` | 235, 438, 442 | C | HOI4 文档目录与游戏设置文件名 `pdx_settings.*` |
| `electron/launch-environment.cjs` | 18 | A | 启动环境记录接受旧来源 `pdx` |
| `electron/launch-records.cjs` | 44 | A | 历史启动记录保留旧来源 |
| `electron/launcher-service.cjs` | 814–926 | A | `pdx_<id>[_rev].mod` 扫描、只读识别与受管旧安装的注册优先级 |
| `electron/launcher-service.cjs` | 394, 1184, 1598, 1226, 1303, 2326–2348 | A | 旧播放集引用、版本固定、只读编辑/更新限制 |
| `electron/launcher-service.cjs` | 472, 1117, 1805 | C | HOI4 文档目录与游戏设置文件名 |
| `electron/launcher-service.cjs` | 153 | E | KeyValues/Paradox 描述文件格式的历史注释 |
| `electron/launcher-service.cjs` | 2006 | A | 官方启动器播放集导入的 `origin: "paradox:<id>"` 历史来源标记 |
| `electron/main.cjs` | 933–961 | A | 旧 `pdx` 模组的更新/删除只读错误 |
| `electron/main.cjs` | 1089, 1091 | D | HOI4 官方论坛与支持页面链接 |
| `electron/main.cjs` | 1203–1209 | A | 旧 `pdx:<id>` 引用的外部页面链接；不订阅/下载 |
| `electron/maintenance-service.cjs` | 75 | C | 游戏设置文件名模式 |
| `electron/mod-project-upstream.cjs` | 115, 116, 159, 185 | B | 旧 `pdx` 上游记录可读，但检查/获取返回“不支持” |
| `electron/mod-projects.cjs` | 79, 632 | B | 旧项目记录的 `provider: "pdx"` 与旧成员 ID 继续可读 |
| `electron/news-service.cjs` | 105–112 | D | 官方新闻/社区主机白名单，与 PDX Mods 平台无关 |
| `electron/onboarding.cjs` | 18 | A | 合同 15.2 的 `pdxCount` 快照字段 |
| `electron/playset-snapshots.cjs` | 928 | B | 旧组合快照成员 ID 正则接受 `pdx:` |
| `electron/playset-transfer.cjs` | 44–51, 103–129, 174–186, 301–318, 366, 422 | B | 旧 `pdxId`/`pdx:` 引用在设置与导入/导出文档中继续解析，保留版本固定 |
| `electron/relative-path.cjs` | 4, 5 | E | 合同 16.4 要求的改名历史说明 |

### 3.2 src

| 文件 | 行 | 分类 | 理由 |
| --- | --- | --- | --- |
| `src/ModContextMenu.jsx` | 44, 325, 331–364 | A | 旧 `pdx` 模组：来源页/更新/删除/创建项目禁用，只读 |
| `src/ModProjects.jsx` | 104, 360, 586 | B | 旧 `pdx` 上游项目显示 `Paradox（旧）` 和“不支持” |
| `src/PlaysetWorkspace.jsx` | 346, 347 | A | 旧来源显示 `Paradox（旧）` |
| `src/pages/mods/ModsPage.jsx` | 578 | A | 同上 |
| `src/app/overlays.jsx` | 245, 246 | A | 模组详情来源显示 `Paradox（旧）` |
| `src/app/App.jsx` | 527, 528, 571 | A | 旧成员 ID 识别与旧版本固定阻塞原因识别 |
| `src/app/App.jsx` | 261 | E | “Steam 与 Paradox 官方启动器写同一用户目录”的历史注释 |
| `src/pages/onboarding/OnboardingPage.jsx` | 373, 417–420 | A | 合同 15.2/onboarding.md 规定的 Paradox Mods 跳过提示与 `pdxCount` 徽标 |
| `src/pages/settings/GameSettings.jsx` | 93 | C | 游戏设置文件名 `pdx_settings` |
| `src/pages/settings/SettingsPage.jsx` | 66 | C | “与 Paradox Interactive 无关联”法律声明 |
| `src/SteamWorkshop.jsx` | 220, 481 | E | 说明旧目录已删除的历史注释 |
| `src/pages/discover/DiscoverPage.jsx` | 7 | E | 发现页只保留 Steam 的历史说明 |
| `src/preview.js` | 820, 823, 862 | F | 浏览器预览仍能演示旧 `pdxId` 导入/导出数据形状；不连接真实平台 |
| `src/preview.js` | 923, 974 | A | 合同 15.2/12.2 的 `pdxCount`、`pdx` 字段示例 |

### 3.3 scripts

| 文件 | 行 | 分类 | 理由 |
| --- | --- | --- | --- |
| `scripts/test-campaign-ui.mjs` | 38 | C | 夹具使用 HOI4 文档目录 `Paradox Interactive` |
| `scripts/test-coverage-ui.mjs` | 38 | C | 同上 |
| `scripts/test-game-instances-ui.mjs` | 56 | C | 同上 |
| `scripts/test-i18n-ui.mjs` | 34 | C | 同上 |
| `scripts/test-i18n-ui.mjs` | 320–322 | E | 测试契约 16.1 删除来源筛选的历史注释 |
| `scripts/test-i18n-ui.mjs` | 327, 334 | F | 断言来源筛选不出现 `Paradox Mods` 项；库中旧来源仍可由搜索找到 |
| `scripts/test-diagnostics-ui.mjs` | 26 | C | 诊断路径使用游戏设置文件名 `pdx_settings.txt` |
| `scripts/test-diagnostics-ui.mjs` | 60 | C | HOI4 文档目录 |
| `scripts/test-mod-context-menu-ui.mjs` | 48, 91, 226 | F | 注册 `pdx_456` 已安装描述文件，验证旧来源只读行为 |
| `scripts/test-mod-thumbnails-ui.mjs` | 53, 124–127, 262, 424 | F | 验证旧 `pdx` 模组封面可显示 |
| `scripts/test-mod-projects-ui.mjs` | 41 | C | HOI4 文档目录 |
| `scripts/test-mod-projects-desktop.cjs` | 52 | C | 同上 |
| `scripts/test-performance-ui.mjs` | 42 | C | 同上 |
| `scripts/test-performance-comparison-ui.mjs` | 44 | C | 同上 |
| `scripts/test-playsets-ui.mjs` | 37 | C | 同上 |
| `scripts/test-snapshots-ui.mjs` | 41 | C | 同上 |
| `scripts/test-workflows-desktop.cjs` | 44 | C | 同上 |
| `scripts/test-triage-ui.mjs` | 73 | E | 说明模组描述文件位于 Paradox 用户目录的注释 |
| `scripts/test-ui.mjs` | 94, 805, 822 | E | 记录合同 16.1 已删除 PDX 入口的历史注释 |

### 3.4 tests

| 文件 | 行 | 分类 | 理由 |
| --- | --- | --- | --- |
| `tests/launcher-service.test.cjs` | 22, 1200, 1259, 1291, 1387, 1460 | C | HOI4 文档目录与游戏设置文件名 |
| `tests/launcher-service.test.cjs` | 132–160, 1588–1602 | A | 旧 `pdx` 来源扫描、播放集成员与旧版本固定 |
| `tests/launcher-service.test.cjs` | 1720–1865 | A | 旧 `pdx_*.mod` 路径解析、固定版本与受管安装优先级 |
| `tests/playset-transfer.test.cjs` | 27, 54, 92–133, 161–188, 218–256, 291–363 | B | 旧 `pdxId`/`pdx:` 官方 JSON 导入导出与版本固定 |
| `tests/mod-coverage.test.cjs` | 49, 424–433, 794–844, 912–978 | F | 覆盖检查夹具包含旧 `pdx` 档案 |
| `tests/playset-snapshots.test.cjs` | 31–122, 167, 243, 688–790 | F | 组合快照夹具包含旧 `pdx` 成员 |
| `tests/game-support.test.cjs` | 87–330 | C | 游戏设置文件名 `pdx_settings.*` 与文档目录 |
| `tests/mod-thumbnails.test.cjs` | 427–776 | F | 旧 `pdx` 模组封面登记夹具 |
| `tests/mod-project-integration.test.cjs` | 25 | C | HOI4 文档目录 |
| `tests/mod-project-integration.test.cjs` | 490–511 | B | 新增：旧 Paradox 上游记录可读但不再跟进 |
| `tests/mod-projects.test.cjs` | 472, 474 | B | 旧项目 `upstreamRef.provider: "pdx"` 可读 |
| `tests/mod-removal.test.cjs` | 140–251 | F | 旧来源不可删除、共享登记保护 |
| `tests/news-service.test.cjs` | 198–228 | D | 官方新闻/社区主机校验 |
| `tests/onboarding.test.cjs` | 26, 46 | A | 合同 15.2 的 `pdxCount` |
| `tests/i18n.test.cjs` | 213 | G | 旧 PDX 诊断文案仍可翻译（历史诊断） |
| `tests/i18n.test.cjs` | 309 | G | 旧 PDX 预览图校验文案仍可翻译 |
| `tests/playset-import-names.test.cjs` | 21, 138 | C/B | 官方数据库夹具含旧 `pdxId` 列 |
| `tests/backup-retention.test.cjs` | 21, 34 | C | 文档目录与游戏设置文件名 |
| `tests/campaign-instances.test.cjs` | 20 | C | 文档目录 |
| `tests/coverage-evidence.test.cjs` | 22 | C | 文档目录 |
| `tests/diagnostic-transport.test.cjs` | 124 | C | 游戏设置文件名 |
| `tests/launch-write-errors.test.cjs` | 22 | C | 文档目录 |
| `tests/maintenance-service.test.cjs` | 130 | C | 游戏设置文件名 |
| `tests/mod-project-remove.test.cjs` | 21 | C | 文档目录 |
| `tests/snapshot-discard.test.cjs` | 28 | C | 文档目录 |
| `tests/structured-diagnostics.test.cjs` | 16 | C | 游戏设置文件名 |
| `tests/system-folders.test.cjs` | 147 | C | 文档目录 |
| `tests/library-empty.test.cjs` | 28 | F | 空状态模块对任意 `source` 值的夹具 |
| `tests/steam-missing.test.cjs` | 65 | F | 缺失模组流程忽略非 Steam 来源的夹具 |
| `tests/main-migration.test.cjs` | 1092, 1094 | A | 旧 `pdx:123` 不可从右键删除 |
| `tests/relative-path.test.cjs` | 3, 5 | E | 合同 16.4 要求的改名历史说明 |

## 4. 翻译中的旧文案

`src/locales` 中 10 个非英语语言各 117 行、英文 6 个文件共 119 行命中。逐键清单见 `test-results/roadmap-3/p5/locale-en-matches.txt`（117 个唯一中文键）。

仍被代码/界面引用的键：

- `Paradox（旧）`、`Paradox 上游已不支持。`：本轮新增，用于 16.3/16.4 的旧来源与旧上游显示。
- `请选择 Steam 来源模组。`：项目链接来源的新错误。
- onboarding 的两条 Paradox Mods 跳过文案、设置页法律声明、`pdx_settings` 游戏设置文案。
- 只读限制相关：`已安装的 Paradox 模组由内容提供方管理，无法在此编辑。`、`当前预设要求的 Paradox 模组版本未安装或无法核实：`、`模组「{0}」要求的 Paradox 版本 {1} 未安装或无法核实，请先安装该版本。`、`模组「{0}」缺少有效的数字 Steam 或 Paradox ID。`

其余为已删除 PDX 平台功能（目录、账户、订阅、下载、存储迁移、发布、签名）的历史文案。当前代码不再产生这些消息，但保留翻译用于旧诊断/旧日志的显示兼容；没有新增任何未翻译中文。

## 5. 验证

| 命令 | 结果 |
| --- | --- |
| `npm test` | **1074/1074 通过**，0 失败（删除 10 个只测已删除 PDX 目录模块的用例，新增 1 个旧上游兼容用例） |
| `node --check`（全部 `electron/*.cjs` 与 `scripts/*.cjs`） | 通过，无悬空 `require` |
| `node node_modules/vite/bin/vite.js build` | 通过 |
| `npm run test:ui` | 64 项通过 |
| `npm run test:diagnostics-ui` | 通过（en/de/ja 三语言、无 renderer 错误、无外部请求） |
| `npm run test:dlc-search-clear-ui` | 7 项通过 |
| `npm run test:snapshot-phase-ui` | 5 项通过 |
| `npm run test:i18n-ui` | 通过（12 种语言、诊断翻译、无外部请求） |
| `npm run test:mod-menu-ui` | 42 项通过 |
| `npm run test:projects-ui` | 17 项通过 |
| `npm run test:playsets-ui` | 50 项通过 |
| `npm run test:workshop-ui` | 95 项通过 |
| `npm run test:steam-missing-ui` | 通过 |
| `npm run test:game-detect-ui` | 4 项通过 |
| `npm run test:instances-ui` | 21 项通过 |
| `npm run test:updates-ui` | 28 项通过 |
| `npm run test:changes-ui` | 9 项通过 |
| `npm run test:deps-ui` | 11 项通过 |
| `npm run test:undo-ui` | 10 项通过 |
| `npm run test:campaign-instances-ui`、`test:coverage-rescan-ui`、`test:dlc-empty-ui`、`test:mod-library-empty-ui`、`test:performance-notes-ui`、`test:playset-delete-ui`、`test:playset-import-ui`、`test:playset-names-ui`、`test:project-delete-ui`、`test:snapshot-discard-ui` | 均以退出码 0 完成（输出 `no renderer errors`） |

已知与本轮无关的失败：

- `npm run test:workflows-desktop`：在旧的 `.compact-home-card` 断言超时（P3 之后首页结构已改）；日志中的缺失 IPC 是 `app:runtime`、`triage:state`、`onboarding:snapshot`、`launches:changes` 等，与本次删除的 `pdx-storage:state` 无关。
- `npm run test:projects-desktop`：缺少 `app:runtime`、`campaigns:state`、`performance:state`、`onboarding:snapshot`、`triage:state`、`launches:changes` 等假 IPC；同样不是 `pdx-storage:state` 的调用方。
- 这两个桌面脚本的失败属于既有夹具漂移；没有为本轮改动断言或删用例。

证据：`test-results/roadmap-3/p5/`（grep 前后列表、逐文件行号、各命令日志、构建日志）。
