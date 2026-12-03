# 设置（`page === "settings"`）

参考：`reference/png/Settings.png`（常规）、`Settings--game.png`、`Settings--steam.png`、`Settings--storage.png`、`Settings--maintenance.png`。

现有实现都在 `src/App.jsx` 的设置分支（约 1533 行起）：`LauncherUpdates`、`GameInstances`、`LanguagePanel`、`AccountPanel`、`GameOptionsPanel`、游戏安装面板、`PdxStorage`、启动偏好面板、本地资料面板、`MaintenancePanel`。重构后拆到 `src/pages/settings/` 下，每组一个文件。

## 1. 变化概要

- 原来一长串面板改为 5 组，左侧分组导航，右侧只显示当前组，每组控制在一屏以内（1320×900）。
- 去掉 Paradox 账户（`AccountPanel`）和 Paradox 模组位置（`PdxStorage`）（P3 起不再显示，合同 16.1 节）。原来的“账户”组改名“Steam”，只管 Steam 客户端连接。
- “游戏安装”放到“游戏”组第一项；分辨率等游戏内设置也归“游戏”组，和启动器自己的设置分开。

## 2. 布局

- 主内容区标准布局，但内层最大宽度 1080px。
- H1“设置”，下面一行两栏：`display:flex; flex-wrap:wrap; align-items:flex-start; gap:24px`。
  - 左：分组导航 `nav aria-label="设置分组"`，`flex:1 1 190px; max-width:210px`，项间距 2。
  - 右：内容区 `flex:999 1 560px; min-width:0; max-width:820px`，纵向，卡片间距 16。
- 分组按钮：内边距 9px 12px，圆角 6，图标与文字间距 10，左对齐；第一行 14px 组名，第二行 12px `--faint` 说明；18px 图标（线宽 1.7，顶部下移 2px）。当前组：底色 `--nav-active`、文字 `--text`、图标金色、`aria-current="true"`；其他：透明底、`--text-secondary`、图标 `--muted`；悬停底色 `--panel`。
- 设置卡片：卡片外观（无内边距）；头部内边距 16px 20px、下边框 `--divider`、H2（右侧可放状态胶囊）；设置行内边距 14px 20px、行间 1px `--row-line`，`display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:16px`；左侧标签 14px/600 + 说明 13px `--muted`（`flex:1 1 320px`），右侧控件（下拉框高 34、最小宽 180；开关；按钮）。
- 当前组记在会话级视图记忆里（`useRememberedView`）。其他页面可以直接打开某一组（例如启动区“去处理”打开“游戏”组），导航函数需要支持 `openPage("settings", { group })`。

## 3. 分组内容

### 3.1 常规（图标 `Settings2`，说明“语言、启动偏好”）

**启动器语言**

| 行 | 控件 | 数据 |
| --- | --- | --- |
| 界面语言 / “只改变启动器界面，不改变游戏语言、模组名称和远端内容。” | 下拉框，12 种语言用各自的本地名称（简体中文、繁體中文、English、Deutsch、Français、Español、日本語、한국어、Polski、Português、Русский、Türkçe） | 现有 `LanguagePanel` 的逻辑与 `src/language-info.json` |

**启动偏好**

| 行 | 控件 | 数据 |
| --- | --- | --- |
| 默认启动模式 / “使用此游戏版本在官方配置中定义的启动参数。” | 下拉框：标准模式 / 调试模式 | `launchMode`（和启动区的模式菜单是同一个值） |
| 启动游戏后关闭启动器 / “游戏进程创建成功后，自动关闭此窗口。” | 开关 | `launcherPreferences.closeOnLaunch` |
| 模组配置备份 / “应用模组、DLC 和游戏设置前自动备份，启动失败时恢复。” | 只读文字“始终开启”（`--muted`） | 无 |

第二轮在这一组追加（各自的规范里有细节）：

| 卡片 / 行 | 来自 |
| --- | --- |
| 启动偏好里加一行“游戏运行时缩到托盘”（开关），与“启动游戏后关闭启动器”互斥 | 想法 11，`features/desktop-integration.md` |
| 新卡片“通知”：每种系统通知一个开关 | 想法 11 |
| 新卡片“显示”：界面缩放 90% / 100% / 110% / 125% | 想法 12，`features/i18n-scale.md` |
| 启动偏好末尾加次要按钮“重新运行首次启动引导” | 想法 13，`features/onboarding.md` |

### 3.2 游戏（图标 `Gamepad2`，说明“安装目录、版本隔离、游戏内设置”）

**游戏安装**（头部右侧状态胶囊：找到时绿色圆点 +“已找到游戏”，没找到时问题色 +“未找到游戏”）

- 说明：“选择包含 hoi4.exe 的钢铁雄心 IV 安装目录。”
- 一行：路径框（`code` 样式：高 36，内边距 0 12，1px `--divider` 边框，圆角 6，底色 `--panel-inset`，12px 等宽 `--text-secondary`，单行省略，`flex:1 1 320px`；没配置时写“尚未配置游戏目录”）+ 次要按钮“选择目录”“自动检测”（高 36）。
- 数据：现有 `selectGameDirectory`、`detectGame`。

**版本隔离**（头部右侧次要按钮“添加独立版本”）

- 说明：“每个版本各自保存播放集、DLC 选择和游戏设置；Steam 创意工坊内容仍然共享。”
- 列表每项：名称（14px）+ 当前项后面接金色细边小标签“当前”；第二行 12px `--muted`“{版本号} · 沿用原用户目录 / 独立用户目录”；右侧小按钮“重命名版本”“移除版本”（危险色字；默认版本没有移除）。小按钮高 30、12px。
- 数据：现有 `GameInstances` 组件的全部逻辑（`createGameInstance`、`renameGameInstance`、`removeGameInstance`），只换外观。切换版本在侧栏启动区，这里不放切换按钮。

**游戏内设置**

- 说明：“点击启动时写入 pdx_settings：只改你动过的项，原文件先备份。”
- 表单两列网格（窄时单列），每项“标签在上、控件在下”（标签 13px `--text-secondary`，间距 6）：显示模式、显示器、渲染器、全屏分辨率、窗口分辨率、刷新率、游戏语言（下拉框，高 34），垂直同步（开关）。
- 数据：现有 `GameOptionsPanel` 的布局和取值（`state.gameOptions.layout/values`），字段由游戏版本决定，不写死。

### 3.3 Steam（图标 `User`，说明“客户端连接、创意工坊”）

**Steam 客户端**（头部右侧状态胶囊：已连接绿色 +“已连接”；未连接 `pill-dim` +“未连接”）

- 说明：“连接正在运行的 Steam 客户端后，可以浏览、订阅和更新创意工坊模组。”
- 未连接：`btn-gold-outline`“连接 Steam”。已连接：显示“已连接 Steam · {账户名}”和次要按钮“断开连接”。
- 数据：现有 `getSteamState`、`connectSteam`、`disconnectSteam`。连接失败的提示沿用现有文案。

**创意工坊**（第二轮新增，想法 13，和首次启动引导第 2 步是同两个值）

| 行 | 控件 | 数据 |
| --- | --- | --- |
| 启动游戏前检查创意工坊更新 / “有更新没下载完时，启动区会提示等待。” | 开关，默认开 | `launcherPreferences.checkWorkshopBeforeLaunch`（合同 15.3 节） |
| 新订阅的模组自动加入当前播放集 / “关闭时只放进模组库，由你决定加到哪个播放集。” | 开关，默认关 | `launcherPreferences.autoAddSubscribed` |

行为见 `features/onboarding.md` 第 4 节。

### 3.4 存储（图标 `HardDrive`，说明“本地资料与目录”）

**本地资料**：每行左侧名称（14px/600）+ 下面等宽小字路径，右侧次要按钮“打开”：

| 名称 | 路径来源 |
| --- | --- |
| 游戏用户目录 / 本地模组 | `state.paths.userData`（现有，随版本实例变化） |
| Steam 创意工坊模组 | `state.paths.workshopContent`（新增，合同 3.3 节；找不到 Steam 库时为 `null`，这一行写“未找到 Steam 库”且不放按钮） |
| 启动器设置 / 播放集 | `state.paths.settings`（现有） |

“打开”调用新增的 `api.openSystemFolder(key)`（合同 3.3 节，只接受合同列出的固定键，这里用 `userData`、`workshopContent`、`settings` 三个；不接受渲染层传来的路径）。

### 3.5 维护（图标 `Wrench`，说明“更新、缓存、诊断”）

**启动器更新**：沿用 `LauncherUpdates` 的逻辑。显示“当前版本 {0}”、说明“从 GitHub 正式版检查更新，下载后先校验再安装。”、次要按钮“检查更新”、`btn-link`“打开 GitHub 发布页”。下载进度和安装步骤沿用现有界面，换成新组件样式。

**维护与诊断**（三行，`MaintenancePanel` 的逻辑）：

| 行 | 控件 |
| --- | --- |
| 缓存备份 / “清理前先将选中内容移入备份。游戏运行时暂不执行清理或恢复。” | 次要按钮“备份并清理缓存” |
| 已删除的本地模组 / “删除本地模组时会把文件移到这里，可以恢复或彻底删除。” | 次要按钮“查看（{0}）” |
| 导出诊断 / “生成脱敏的诊断 ZIP，包含报告和最近的日志。” | 次要按钮“导出诊断” |

页脚：12px `--faint`“IRONCLAD {版本} · 与 Paradox Interactive 无关联。游戏及模组版权归各自所有者所有。”

## 4. 验收

- 5 个分组分别与参考图一致；每组在 1320×900 下不需要滚动（“游戏”组允许略超一屏，但“游戏安装”和“版本隔离”必须在首屏）。
- 界面上没有 Paradox 账户、Paradox 模组位置、下载限速等 Paradox Mods 相关内容（P3 完成后）。
- 从启动区“去处理”能直接打开“游戏”组。
- `npm run test:i18n-ui` 的设置页检查改为逐组检查；`test:updates-ui`、`test:diagnostics-ui`、`test:instances-ui`、`test:game-detect-ui` 按新结构更新并通过。
