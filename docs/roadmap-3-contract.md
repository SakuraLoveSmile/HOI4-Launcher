# Roadmap 3 实现合同

状态：计划中，2026-11-30 起草，尚未实现。阶段与验收见 [roadmap-3.md](roadmap-3.md)，界面规范见 [`docs/ui-refactor/`](ui-refactor/README.md)。

这份合同规定数据从哪来、接口叫什么、能做什么、不能做什么。界面规范里写“合同 X 节”的地方都指这里。和规范、原型冲突时以这里为准。

## 1. 总则

### 1.1 不变的约定

- IPC 通道名 `领域:动作`（动作用短横线），preload 方法用驼峰（例：`system:open-folder` ↔ `openSystemFolder`）。主进程对每个输入做严格校验：对象只接受列出的键，字符串限长，拒绝 NUL。
- 主进程错误继续用现有的诊断信封（`electron/diagnostic-message.cjs`，preload 恢复为带诊断的 rejected Error）。新文案走 i18n（第 9 节）。
- 渲染层不向主进程传文件路径。例外只有拖入导入（第 12 节），且受令牌约束。系统文件选择框选出的路径留在主进程。
- 不新增联网地址。CSP 只在 P5 删减（第 16 节）。
- 浏览器预览（`!window.launcher`）必须能看到每个新状态（第 8 节）。
- 测试只读真实数据；写入一律用隔离夹具。不启动真实游戏，不改真实 Steam 订阅（见 `ROADMAP.md` 约束）。

### 1.2 新增文件与存储一览

| 位置（启动器数据目录 `app.getPath("userData")` 下） | 内容 | 节 |
| --- | --- | --- |
| `launch-records/records.json` | 启动记录 | 6.1 |
| `crash-triage/session.json` | 当前崩溃排查 | 10.1 |
| `campaigns/dismissed.json` | 发现横幅里被忽略的存档 | 7.1 |
| `drop-staging/<uuid>/` | 拖入 ZIP 的临时解压目录，提交或取消后删除 | 12.3 |

设置文件 `settings.json` 只在 `launcherPreferences` 里加字段（3.1 节）。

## 2. 渲染层结构（P1）

### 2.1 目标目录

```
src/
  main.jsx
  app/        App.jsx（只做组合）、navigation.js、locks.js、undo.js、toasts.js、shortcuts.js
  shell/      AppShell.jsx、Titlebar.jsx、Sidebar.jsx、LaunchDock.jsx、launch-dock-state.mjs、shell.css
  ui/         Button、Pill、Tag、Switch、Segmented、Select、Menu、Popover、Drawer、Dialog、
              UndoToasts、ListRow、Callout、Progress、Kbd（每个一个 .jsx），样式 ui.css
  pages/      home/ mods/ dlc/ discover/ campaigns/ performance/ projects/ settings/ triage/ onboarding/
  features/   changes/ deps/ triage/ palette/ drop-import/ desktop/（纯逻辑放 .mjs，便于 Node 测试）
  styles/     tokens.css、base.css（只放变量和全局样式；组件和页面的样式放在各自目录里）
  locales/    不动
```

现有逻辑模块（`member-order.mjs`、`bulk-add.mjs`、`source-filter.mjs`、`playset-name.mjs`、`playset-delete.mjs`、`focus-keep.mjs`、`launch-exit.mjs`、`polling.mjs` 等）可以移进对应目录，导出不变。

### 2.2 拆分规则

- P1 只搬代码、不改行为、不改外观。验收：P1 前后用预览数据在 1320×900 和 1000×740 截取每个页面，逐像素一致；现有 Node 和 UI 测试不改断言、全部通过。
- `styles.css` 在 P1 只按原来的顺序切成 `src/styles/legacy-*.css`，入口按原顺序导入，保证层叠不变；颜色原样搬。P2、P3 重写外壳、组件和页面时换成新样式文件，旧文件随对应页面一起删除。
- 全局忙锁 `perform()` 在 P1 保留原样，P2 换成资源锁（第 4 节）。

### 2.3 必须同步修改的测试

- `tests/i18n.test.cjs` 的“界面字面量”检查现在只读 `src/` 根目录下的 `.jsx`（`fs.readdir` 不递归）。拆分前先改成递归扫描 `src/**/*.{jsx,js,mjs}`，否则移进子目录的文件会悄悄失去检查。这一步是 P1 的第一项，单独验证：故意在子目录文件里放一个中文 JSX 文本，测试必须失败。
- 引用旧文件路径的 UI 脚本按新路径更新（目前 `scripts/` 和 `tests/` 里没有直接引用 `src/App.jsx` 的地方，拆分后再查一遍）。

## 3. 状态、设置与导航

### 3.1 新增设置字段

全部在 `launcherPreferences` 里，由 `electron/launcher-service.cjs` 的 `normalizeProfileSettings` 严格校验（白名单加键、类型、取值），并补 Node 测试：

| 字段 | 类型与取值 | 默认 | 用途 |
| --- | --- | --- | --- |
| `trayWhileRunning` | boolean | false | 游戏运行时缩到托盘（13.2 节）。和 `closeOnLaunch` 不能同时为 true，保存时拒绝 |
| `restoreOnGameExit` | boolean | true | 游戏退出后恢复窗口 |
| `notifications` | `{crash, workshopUpdated, readyToPlay}`，三个 boolean，键必须齐全 | 全部 true | 系统通知开关（13.3 节） |
| `uiScale` | 90 / 100 / 110 / 125 | 100 | 界面缩放（14.3 节） |
| `onboardingCompleted` | boolean | 新文件 false；旧文件缺这个字段时按 true 读取 | 首次启动引导（15.1 节） |
| `checkWorkshopBeforeLaunch` | boolean | true | 启动前检查创意工坊更新（15.3 节） |
| `autoAddSubscribed` | boolean | false | 新订阅自动加入当前播放集（15.3 节） |

- `homeLayout` 继续接受、原样保存，但 P3 起界面不再读取（总览只有一种布局）。
- 保存偏好时照旧展开并保留完整的 `launcherPreferences`。
- 降级影响：0.30 及更早版本的严格校验不认识这些键，会拒绝读取设置文件。交付记录里写明：降级前先备份设置文件。

### 3.2 页面与导航

页面 id：`home`、`mods`、`dlc`、`discover`、`campaigns`、`performance`、`projects`、`settings`、`triage`（导航高亮 `mods`）、`onboarding`（整窗，不显示侧栏和启动区）。

`openPage(id, params)`（`src/app/navigation.js`）。这是一个状态式路由，不用 URL。参数如下：

| 页面 | 参数 |
| --- | --- |
| `mods` | `focusModId`、`category`（6.3 节的类别 id）、`status`（`all/in/out/problem`）、`view`（`library/deps`） |
| `settings` | `group`（`general/game/steam/storage/maintenance`）、`focusRow`（行 id） |
| `discover` | `category`、`query`、`panel`（`missing` = 打开“补齐当前播放集”） |
| `campaigns` | `campaignId` |
| `projects` | `projectId`、`upstream`（boolean，定位到上游候选比较） |
| `performance` | `campaignId`（按战役筛选） |
| `home` | `openChanges`（boolean，打开变化浮层） |

切换页面后滚动回顶部（现有行为）。会话级视图记忆 `useRememberedView` 保留。

### 3.3 路径与系统目录

`getState().paths` 新增三项。都由主进程算出，渲染层只用来显示：

| 键 | 值 |
| --- | --- |
| `workshopContent` | 扫描模组时第一个存在的 `<Steam 库>/steamapps/workshop/content/394360`；没有时为 `null` |
| `localMods` | `<userData>/mod` |
| `gameLogs` | `<userData>/logs` |

新 IPC：

- `system:open-folder`（`openSystemFolder(key)`）：`key` 只能是 `userData`、`localMods`、`gameLogs`、`workshopContent`、`settings`（打开设置文件所在目录）。主进程按当前状态解析路径，用 `shell.openPath` 打开。目录不存在时报“目录不存在：{0}”，不创建目录。
- `system:game-log-summary`（`getGameLogSummary()`）：返回 `{latest: {name, modifiedAt} | null}`。只列 `gameLogs` 目录里 `.log` 文件的名字和修改时间，不读内容。
- `app:runtime`（`getRuntimeInfo()`）：返回 `{packaged, platform, version, workArea: {width, height}}`，供伪语言（14.2 节）、界面缩放（14.3 节，`workArea` 是窗口所在屏幕的工作区）和平台判断使用。

## 4. 资源锁（P2）

全局忙锁 `perform()` 换成按资源加锁（`src/app/locks.js`，`useLock(key)` 返回 `{locked, run(fn)}`）：

| 键 | 覆盖的写操作 |
| --- | --- |
| `playset:<id>` | 成员增删、开关、排序、全部停用、批量加入、应用建议顺序、还原播放集、停用问题模组 |
| `playsets` | 新建、复制、重命名、删除、切换播放集，导入播放集 |
| `dlc` | DLC 启停 |
| `instance` | 切换、新建、重命名、移除版本实例，改游戏目录（锁住期间其他所有写操作也等待） |
| `campaign:<id>` | 战役的绑定、继续准备、冻结、解除冻结、备注、备份 |
| `project:<id>` | 本地项目的所有写操作 |
| `snapshots`、`coverage`、`steam`、`settings` | 对应工具、Steam 操作、其他设置项 |
| `launch` | 启动游戏。启动进行中，当前播放集和 `dlc` 的写操作也禁用 |

- 锁只用来管界面。主进程现有的串行队列（`serialized`、`maintainFiles`）照旧是最终保证。
- 被锁的控件立即禁用并显示进行中状态（如“正在保存…”）；超过 2 秒仍未结束，在旁边写原因“{资源} 正在处理”。
- 同一资源的第二个操作排队还是拒绝：开关、排序这类连续操作排队（沿用 `member-order.mjs` 的乐观队列）；其余拒绝。

## 5. 撤销（想法 4）

### 5.1 模型

撤销只在渲染层实现（`src/app/undo.js`）。每次可撤销的操作执行成功后压入一条记录：

```
{ id, label, scope, revision, apply: async () => void, link?: {label, run} }
```

- `scope`：`playset:<id>`、`playsets`、`dlc`、`campaign:<id>`、`project:<id>`、`triage`。
- `apply` 用操作前保存的快照恢复，只写这个范围内的对象：例如恢复一个播放集时，先读当前设置，只把这一个播放集换回快照，再 `saveSettings({playsets, activePlaysetId?})`。不整体覆盖 `playsets` 数组。
- 最多同时 3 条（`components.md` 第 8 节）；10 秒后自动消失。
- 记录默认显示成右下角的撤销提示。例外：崩溃排查结果卡片上的“停用”显示成页内提示（`features/crash-triage.md` 2.3 节），也压一条记录，失效和撤销规则相同。

### 5.2 失效规则

- 每个范围有一个修订号，这个范围的任何写操作（不管来自哪个页面）都让它加一。记录压入时记下操作完成后的修订号；修订号变了，这条记录立即失效并从界面移除。
- 切换当前播放集时清空所有 `playset:*` 记录。`playsets` 范围的记录（切换、删除播放集）保留。
- 撤销成功后，比它新的记录全部移除。撤销失败（例如对象已被删除）时显示错误提示“撤销失败：{原因}”，并移除这条记录。
- Ctrl+Z 和命令面板的“撤销上一步”只撤销最新的一条记录，而且只在这条记录之后没有发生任何别的写操作（任何范围，包括不压记录的单个开关、排序）时才执行；否则显示“没有可以撤销的操作”。这样按 Ctrl+Z 永远不会撤销用户已经忘掉的更早一步。撤销提示上的“撤销”按钮不受这一条限制，只看它自己范围的修订号。

### 5.3 可撤销的操作

| 操作 | 快照 | 撤销 |
| --- | --- | --- |
| 移除成员、全部停用、批量加入、应用建议顺序、移到某模组之后、加入或启用参考模组、停用全面转化冲突中的一个、还原播放集（6.2 节）、停用问题模组（10 节）、自动加入新订阅（15.3 节） | 这个播放集对象 | 换回这个播放集 |
| 删除播放集 | 播放集对象、原位置、原 `activePlaysetId` | 插回原位置，切回它 |
| 切换播放集（含继续战役自动切换、命令面板） | 原 `activePlaysetId` | 切回 |
| DLC 批量启停 | 当前生效的 DLC 选择（播放集上的 `disabledDlcIds`，没有时为全局的） | 写回 |
| 拖入导入 | 主进程返回的撤销令牌 | `drop:undo`（12.4 节） |
| 从头开始排查、结束排查 | 主进程返回的旧会话 | `triage:restore`（10.6 节） |

单个开关、上移下移、拖动排序不压记录。删除文件、清空回收目录、丢弃快照、移除项目、冻结/解除冻结、移除版本实例仍用确认对话框，不提供撤销。

## 6. 启动记录、变化与加载顺序

### 6.1 启动记录

主进程新模块 `electron/launch-records.cjs`：`createLaunchRecords({storageDirectory, now?})`，存储 `launch-records/records.json`：`{schemaVersion: 1, records: LaunchRecord[]}`，新的在后。上限 500 条、8 MiB，超出时删最旧的。写入用原子写。文件损坏时改名为 `records.corrupt-<时间>.json` 保留证据，从空记录开始，并在状态里给警告。

```
LaunchRecord = {
  schemaVersion: 1, id,
  purpose: "play" | "campaign" | "triage",
  campaignId: string|null, triageId: string|null, triageRound: number|null,
  instanceId, instanceName, gameVersion,
  playsetId, playsetName,
  members: [{ id, name, source: "local"|"workshop"|"pdx", remoteId: string|null,
              projectId: string|null,   // 本地项目在模组库里是 source "local" + projectId
              enabled: boolean, stamp: string|null, updatedAt: number|null }],  // 按加载顺序，含停用成员
  disabledDlcIds: string[]|null, dlcIds: string[],   // dlcIds = 已安装且启用，排序
  gameOptions: object, launchMode: "normal"|"debug",
  startedAt, exitedAt: string|null,
  exit: { status: "running"|"exited"|"unknown", code: number|null, crashed: boolean|null },
  performanceSessionId: string|null,
  note: string|null,       // 下次备注，7.5 节
  gameDate: string|null    // 游戏退出后从存档头读到的游戏内日期，7.5 节
}
```

- **写入时机**：`launcher:launch` 成功创建游戏进程后立即写入（`exit.status = "running"`）。需要的数据都在 `service.launchGame` 的返回和当时的状态里；`performanceSessionId` 取 `gamePerformance.startSession` 的结果，没有就是 null。
- **退出**：`createLauncherService` 新增可选参数 `onGameExit({pid, code, startedAt, exitedAt})`，在现有子进程 `exit` 处理里调用。记录据此更新为 `exited`，`crashed` 用 `src/launch-exit.mjs` 同样的判断（这个判断移到一个主进程和渲染层都能用的模块里）。启动器启动时，状态还是 `running`、但进程已不在的记录改为 `unknown`（关闭启动器后游戏才退出，或者启动后立即关闭了启动器）。
- **内容戳 `stamp`**：Steam 模组在 Steam 已连接时用 `steam:<installInfo.timestamp>`，`updatedAt` = 这个时间戳（毫秒）；否则和本地模组一样用 `fs:<内容目录 mtimeMs>:<descriptor.mod 大小>:<descriptor.mod mtimeMs>`，`updatedAt` = 目录 mtime。本地项目（有 `projectId` 的成员）固定了检查点时用 `project:<projectVersion>`；用工作区时和本地模组一样按 `fs:` 规则统计工作区目录。只做 stat，不读文件内容。限制：本地模组深层文件的改动可能不改变目录 mtime，这种改动识别不到，写进交付记录。
- **用途**：`purpose` 为 `triage` 的记录不参与“上次启动”、变化检测、战役日志、通知和游戏统计（10.5 节）。
- **IPC**：`launches:list`（`getLaunchRecords({playsetId?, campaignId?, limit?})`，`limit` ≤ 200，新的在前）。

### 6.2 启动前变化（想法 5）

`launches:changes`（`getLaunchChanges()`）在主进程里比较当前状态和**基准记录**。基准 = 同一版本实例、同一播放集 id、`purpose` 不是 `triage` 的最近一条记录。渲染层在状态刷新和播放集写入后调用（300ms 去抖）。

返回：

```
{ baseline: null }   // 这个播放集还没启动过
| { baseline: { recordId, startedAt, playsetName, exit },
    items: ChangeItem[],
    restore: { modOrder, modIds, disabledDlcIds, skippedNames: string[] } | null }
```

`ChangeItem.kind` 和判定（成员按 id 对应）：

| kind | 条件 | 附带 |
| --- | --- | --- |
| `added` | 现在有、基准没有的成员 | `name`、`enabled` |
| `removed` | 基准有、现在没有的成员 | `name`、`previousPosition`（在基准启用成员里的位次，从 1 开始；基准里是停用的则为 null） |
| `moved` | 两边都启用的成员中，按基准顺序求当前序列的最长递增子序列，不在其中的成员 | `name`、`before`（当前顺序里它后面第一个启用成员的名字，没有为 null） |
| `disabled` / `enabled` | 两边都有，启用状态变了 | `name` |
| `updated` | 两边都启用、`stamp` 都不为空且不同 | `name`、`source`、`updatedAt` |
| `dlc` | 启用的 DLC 集合不同 | `enabledCount`、`disabledCount` |
| `game` | 游戏版本不同 | `from`、`to` |
| `mode` | 启动模式不同 | `to` |

- 顺序：按上表从上到下分组；组内按当前加载顺序，`removed` 按基准位次。
- 游戏内设置的变化不列出（启动器自己写入，变化浮层的设计也没有这一项）。
- `restore`：用基准的成员顺序、启用状态和 DLC 选择，去掉库里已经没有的模组（名字放进 `skippedNames`）。只有 `updated`、`game`、`mode` 这几类变化时为 null（界面禁用“还原播放集”）。还原由渲染层用 `saveSettings` 写入，并压一条撤销记录。

### 6.3 模组类别

在扫描结果里给每个模组加 `category` 字段（主进程算），取下表第一条符合的：

| 顺序 | 类别 id | 中文名 | 图标 | 判定 |
| --- | --- | --- | --- | --- |
| 1 | `total-conversion` | 全面转化 | `Map` | `replace_path` 含 `history/states` 或 `history/countries`；或 `replace_path` 至少 5 条；或标签含 `Total Conversion` |
| 2 | `translation` | 汉化 | `Type` | 根目录除描述文件和缩略图外只有 `localisation`；或标签含 `Translation` |
| 3 | `interface` | 界面 | `SlidersHorizontal` | 根目录只有 `interface`、`gfx`（含 `gfx/interface`）和可选的 `localisation` |
| 4 | `music` | 音乐 | `Music` | 根目录只有 `music`、`sound` 和可选的 `localisation`；或标签只有 `Sound` |
| 5 | `graphics` | 美术 | `Image` | 根目录只有 `gfx`（不含 `gfx/interface`）、`portraits` 和可选的 `localisation`；或标签只有 `Graphics` |
| 6 | `mechanics` | 机制与工具 | `SlidersHorizontal` | 其他所有 |

- 根目录只读一层（扫描时每个模组一次 `readdir`，按目录 mtime 缓存）。压缩包形式（`archive=`）的模组只按标签判断。
- 建议顺序（6.5 节）的类别次序：全面转化 0 → 机制与工具 1 → 汉化 2 → 美术、音乐 3 → 界面 4。
- “中文名”就是 i18n 键（第 9 节），英文等语言照常翻译。

### 6.4 加载顺序参考与问题（想法 9）

遵守 0.25.2（`docs/mod-load-order.md`）：描述文件的 `dependencies` 只是加载顺序参考，不能当成必需前置；不报“缺少前置”。

- **解析**：每条参考按“去掉首尾空白、忽略大小写的描述文件原名”在模组库里找。显示别名不参与匹配。整条是纯数字时也按 Steam ID 找。恰好找到一个才算解析成功；找到多个、找不到都算未解析。
- **顺序问题**：启用成员 M 的某条参考解析为启用成员 R，且 R 排在 M 后面，每一对 (M, R) 算一个问题。修正操作“移到 {R} 之后”把 M 移到它所有已启用参考中最靠后的那个后面。
- **全面转化冲突**：两个以上启用成员的类别是 `total-conversion`，算一个问题（不论有几个）。
- **说明（不计入问题数）**：参考解析到库里、但不在播放集的模组（操作“加入 {名称}”：加入后排在 M 之前、启用）；参考解析到播放集里已停用的成员（操作“启用 {名称}”，位置不动，启用后如果排在 M 后面，会照常出现顺序问题）；参考未解析（没有操作）。“加入”只在恰好解析到库里一个模组时提供。
- 问题数 = 顺序问题数 + 全面转化冲突（0 或 1）。
- 纯函数放在 `src/features/deps/deps.mjs`（输入成员、库索引、类别；输出问题、说明、行内标签），主进程不参与。Node 测试覆盖 0.25.2 的 50 项声明夹具：不能产生任何问题，只能产生说明。

### 6.5 建议顺序

纯函数 `suggestOrder(members, references, categories, mode)`，放在 `src/features/deps/suggest-order.mjs`：

- 输入全部成员（含停用的），参考关系只取解析到成员的那些。
- **只修正顺序**（`mode = "fix"`）：反复找第一个“有参考成员排在它后面”的成员，把它移到这些参考成员中最靠后的那个后面，直到没有为止。先用 Tarjan 求强连通分量，互相参考的成员之间的边不参与（避免死循环）。最多迭代成员数² 次，超过就停在当前结果。
- **按类别整理**（`mode = "sort"`）：先按 6.3 节的类别次序做稳定排序，再执行“只修正顺序”。
- 输出 `{order, moved}`，`moved` = 位次变了的成员数。界面上每行的“↑ n / ↓ n / 原第 k 位”由新旧位次相减得到。

## 7. 战役（想法 1、2、3）

在现有 `electron/campaigns.cjs` 上扩展，现有接口和记录格式保持兼容（`schemaVersion` 不变，新字段可选）。

### 7.1 发现与直接绑定

- `campaigns:discover`（`discoverCampaignSaves()`）→ `{items: [{filename, modifiedAt, header}], total}`。列当前版本实例 `save games` 下的 `.hoi4`，排除已绑定的和 `dismissed.json` 里的，按修改时间倒序，最多返回 6 个（`total` 是总数）。
- `header` 尽量读存档头：只读文件开头 64 KiB，文本格式（`HOI4txt` 开头）时取 `player`（国家 tag）、`date`、`version`，有模组列表时也取出（名称数组，最多 500 项）；二进制、压缩、读取失败时 `header = null`。国家只显示 tag，不读游戏本地化文件。
- `campaigns:bind-file`（`bindCampaignFile({filename, name?})`）：`filename` 是相对 `save games` 的路径，必须解析在 `save games` 内且是已存在的 `.hoi4`。不弹选择框，其余规则和现有 `bind` 相同（先备份、以当前配置为基准）。
- `campaigns:dismiss`（`dismissCampaignSaves(filenames)`）：写入 `dismissed.json`（`{<instanceId>: [filename...]}`，每个实例最多 5000 项）。之后修改时间变了也不再出现，手动绑定不受影响。

### 7.2 比对基准与状态

- **基准**：这场战役最近一次 `purpose = "campaign"` 的启动记录（7.5 节的归集规则也算）；还没有时用绑定时的环境（现有记录的 `environment`）。
- `getCampaigns()` 的每个战役新增：
  - `status`：`{kind, count?}`，`kind` 依优先顺序取第一个：`save-missing`、`mods-missing`（count）、`frozen`、`mods-updated`（count）、`config-changed`（count）、`new`、`same`（和 `features/campaigns.md` 1.3 节的胶囊表一一对应）。
  - `comparison`：`[{kind, ...}]`，供“和上次游玩时相比”列表使用。kind 用 6.2 节同名的类别，外加：
    - `missing`：`name`、`source`、`reason`（`unsubscribed` 或 `file-missing`）；
    - `settings`：`count`，游戏内设置和基准不同的项数（只在战役比较里出现，启动前变化浮层不列）；
    - `unchanged`：`aspects` 数组，取值 `order`、`dlc`、`game`；
    - `baseline-new`。
  - `country`、`gameDate`：来自存档头，读不到为 null。
  - `playtime`：`{totalMs, sessions, lastPlayedAt}`，由归集到这个战役的启动记录算出（`unknown` 的记录不计时长）。
- 状态用内容戳（6.1 节）计算，不做完整内容校验；完整校验仍在继续前的 `reviewCampaign` 里做。

### 7.3 按当时的配置继续

`campaigns:prepare-continue`（`prepareCampaignContinue(id)`）：

1. 基准里的播放集还在、而且成员、顺序、启用状态、DLC 选择都和基准一致：直接切换过去。
2. 否则新建播放集“{战役名} · 当时的配置”（名称用 `uniquePlaysetName` 去重），成员和 DLC 按基准设置，再切换过去。不改动任何已有播放集。库里已经没有的模组：Steam 模组照样作为成员写进去（`modReferences` 保留名称、来源、`remoteId`，显示为缺失），这样可以用现有的补齐流程重新订阅；本地模组没法补回，跳过并写进 `skippedNames`。
3. 返回 `{playsetId, created, previousPlaysetId, skippedNames, gameVersion: {from, to} | null}`；`gameVersion` 不同时界面说明“无法回退”。

之后走现有的 `reviewCampaign` → `CampaignReview` → `launcher:launch({campaignId, reviewId})`。渲染层给切换压一条撤销记录（`playsets` 范围）。

### 7.4 冻结

- `campaigns:plan-freeze`（`planCampaignFreeze(id)`）→ `{mods: [{modId, name, bytes}], modCount, bytes}`，只算基准里启用的 Steam 模组（本地模组和本地项目本来就不受 Steam 更新影响，不复制）。大小按 stat 累加，可以取消，有缓存。
- `campaigns:freeze`（`freezeCampaign(id)`）：对每个模组走现有“从已安装模组创建项目”的同一条路径，即 `mod-project-controller.cjs` 的 `createModProject({modId, name: 模组显示名, baselineKnown: true})`（内部是 `upstream.sourceForMod` + `verifyOriginal` + `projects.create`）。模组正在下载或等待更新时这一步会失败，整个冻结随之停止。全部创建完后，新建播放集“{战役名} · 冻结”：成员换成这些项目在模组库里的条目（`source: "local"` + `projectId`，用工作区，不固定检查点），顺序和 DLC 照基准。战役记录写入 `frozen: {projectIds, playsetId, previousPlaysetId, frozenAt}`。取消或失败时删除已创建的项目（走现有项目删除）和播放集，不留下半成品。
- 进度和取消：`campaigns:freeze-progress`（`getCampaignFreezeProgress()` → `{running, done, total, currentName, bytesDone, bytesTotal}`）、`campaigns:cancel-freeze`（`cancelCampaignFreeze()`）。
- 本地项目页上的标签“冻结 · {战役名}”由渲染层用战役记录的 `frozen.projectIds` 反查得到，不写进项目记录。
- `campaigns:unfreeze`（`unfreezeCampaign(id)`）：战役改回冻结前的播放集，清除 `frozen`。本地项目保留。
- 有新版本的判断、看差异、吸收更新都用 Roadmap 2 已有的项目上游接口（`checkModProjectUpstream`、`prepareModProjectMerge`、`previewModProjectMerge`、`applyModProjectMerge`）。

### 7.5 战役日志

- 启动记录归集到战役：通过“继续”启动的记录 `purpose = "campaign"`、带 `campaignId`。普通启动在游戏退出后检查：如果恰好有一个已绑定战役的存档在这次启动和退出之间被修改，就把这条记录归到那个战役（写入 `campaignId`，`purpose` 保持 `play`）。
- 日志条目 = 这个战役的启动记录（新的在前），时长 = 退出时间 − 启动时间（`unknown` 的不显示时长），CPU、内存峰值从 `performanceSessionId` 对应的统计会话读取（统计关闭时没有）。游戏内日期：游戏退出后读一次存档头，写进记录的 `gameDate`。
- `campaigns:set-next-note`（`setCampaignNextNote(id, text)`）：最多 200 字，存进战役记录的 `nextNote`；这个战役的下一条启动记录创建时搬到记录的 `note`，并清空 `nextNote`。
- 游戏统计页会话列表的“战役”列：用会话 id 反查启动记录的 `campaignId`。

## 8. 预览数据

- `src/preview.js` 的 `createPreviewApi()` 为第二节、第三节新增的每个接口给出示例实现，返回值形状和真实接口一致。
- 预览按 URL 参数 `?scenario=<名称>` 选择示例场景，默认 `default`。每个场景在用到它的阶段加入；至少要有这些：

| 场景 | 内容 | 阶段 |
| --- | --- | --- |
| `default` | 现有预览数据：找到游戏、Steam 已连接、当前播放集可以启动、启动过且没有变化 | P2 |
| `launch-blocked` | 当前播放集有已启用的模组文件缺失 | P2 |
| `running` | 游戏运行中，42 分钟前启动 | P2 |
| `crashed` | 上次启动在进入游戏 3 分钟后异常退出（退出码 `0xC0000005`） | P2 |
| `changes` | 当前播放集和上次启动相比，6.2 节的九类变化都有 | P4a |
| `deps-issues` | 当前播放集有顺序问题、全面转化冲突、参考不在播放集、参考已停用、版本不匹配，还有几处变化（对应 `ModsSafety` 参考图） | P4a |
| `campaigns` | 7.2 节的每种状态各一个战役，另有 3 个待绑定的存档 | P4b |
| `triage-round-2` | 崩溃排查第 2 轮（第 1 轮答了“还会崩”） | P4c |
| `triage-found` | 崩溃排查已找到一组 | P4c |
| `palette-zh` | 界面语言为简体中文；模组和播放集让原型的 5 个示例查询得到同样结构的结果 | P4d |
| `waiting-workshop` | “启动游戏前检查创意工坊更新”开着，当前播放集有 2 个模组正在下载 | P4g |
| `onboarding-fresh` | 没有设置文件：显示引导，找到游戏，Steam 已连接，官方启动器有 3 个播放集 | P4g |
| `onboarding-no-game` | 显示引导，没找到游戏，Steam 未连接 | P4g |

- 拖入导入在预览里：`getDroppedFilePath(file)` 返回 `preview://<文件名>`，`inspectDrop` 按扩展名返回三种示例结果（12 节）。
- 预览里没有演示用的切换条（原型画板上的“原型演示”控件都不实现）；徽标沿用“界面预览 · 示例数据”。

## 9. 多语言

- 文案就是 i18n 键：中文原文写在 `t("…")` 或 `<T id="…" />` 里，不拼接句子；变量用 `{0}`、`{name}` 占位。
- 每个新键都要在 11 个语言文件里补上译文：渲染层的英文写进 `src/locales/en-shell.json`，主进程的英文写进 `src/locales/en-backend-c.json`；`de`、`es`、`fr`、`ja`、`ko`、`pl`、`pt`、`ru`、`tr`、`zh-hant` 各一个文件。不允许用英文填充，占位符的种类和次数必须和英文一致（现有测试会查）。
- 原生文案（托盘菜单、通知、跳转列表、对话框标题）用同一套词典，经 `electron/native-i18n.cjs` 查表，界面语言切换后重建托盘菜单和跳转列表。
- 原型文案改动以规范为准，主要有：“依赖”改为“加载顺序参考”或“参考”；不出现“缺少本体”“缺少 {名称}”“依赖完整”“依赖的模组已停用”；“只修正依赖”改为“只修正顺序”；拖入存档的复选框改为说明句。
- 用户内容（模组名、播放集名、路径、存档名、远端标题）不翻译，渲染它们的元素加 `translate="no"`（14.2 节的检查依赖它）。

## 10. 崩溃排查（想法 6）

### 10.1 会话与存储

主进程新模块 `electron/crash-triage.cjs`，存储 `crash-triage/session.json`（同一时间最多一个会话）：

```
TriageSession = {
  schemaVersion: 1, id, status: "running" | "found" | "not-found",
  instanceId,
  source: { playsetId, playsetName, fromRecordId: string|null,
            crash: { code, durationMs } | null },
  disabledDlcIds: string[]|null,          // 开始时原播放集的 DLC 选择
  groups: [{ id, modIds: string[] }],     // 嫌疑组，按加载顺序
  pinnedModIds: string[],                 // 组内继续排查时始终启用（10.4 节）
  baseRound: boolean,                     // 组内排查的第一轮是否“只启用固定模组”
  parent: { triageId, groupId } | null,
  history: [{ crashed: boolean }],        // 每轮的回答
  tests: [{ round, recordId, exit }],     // 每轮实际的测试启动
  result: null | { kind: "found" | "not-found", groupId: string | null },  // groupId null = 固定模组本身
  createdAt, updatedAt
}
```

临时播放集“排查 · {播放集名}”**不写入设置文件**：每轮的启用列表由会话算出，启动时作为覆盖播放集传给启动流程（10.5 节）。所以原播放集和设置里的播放集列表在整个排查期间都不变。

### 10.2 分组

- 只看原播放集里启用的模组。参考关系按 6.4 节解析，只保留两端都是启用成员的边；把边当无向边求连通分量，每个分量是一组。组内按加载顺序排列，组按第一个成员的位置排序。
- 组名（界面）：1 个模组为名称；2 个为“{A} + {B}”；3 个以上为“{A} + {0} 个模组”。

### 10.3 轮次算法

纯函数放在 `src/features/triage/triage.mjs`，主进程和渲染层共用：`deriveTriage(session)` → `{suspects, test, wait, isConfirm, round, maxRemaining, eliminatedAt, records}`。

1. 初始嫌疑 S = 全部组（组内继续排查且 `baseRound` 为真时，第 1 轮先只启用固定模组，见 10.4 节）。
2. 每一轮：|S| ≥ 2 时，本轮启用 T = S 的前 ⌈|S|/2⌉ 组，W = 其余。回答“还会崩”→ S = T；“没崩了”→ S = W。
3. |S| = 1 时：如果这一组刚刚在一轮里单独启用（T 只有这一组）并且回答“还会崩”，它就**已确认** → 结果 `found`。否则进入**确认轮**：只启用这一组。回答“还会崩”→ `found`；“没崩了”→ `not-found`。
4. **最坏剩余轮数** F（含当前轮）：F(1, 已确认) = 0；F(1, 未确认) = 1；|S| = s ≥ 2 时，令 t = ⌈s/2⌉、w = s − t，F(s) = 1 + max(t = 1 ? 0 : F(t), F(w))。例：F(2)=2，F(3)=3，F(6)=4，F(11)=5，F(100)=8。界面的“最多还要 {0} 轮”和进度条段数都用它；原型的“最多还要 3 轮”是没算确认轮的旧算法。
5. 每轮的启用列表 = 固定模组 + T 中各组的模组，按原播放集的加载顺序。
6. “退回上一轮”撤掉最后一个回答（结果随之清空，状态回到 `running`）。“从头开始”保留来源，按原播放集当前内容重新分组，清空回答和测试。

### 10.4 组内继续排查

结果是多模组的一组时，`triage:start({withinGroup: {triageId, groupId}})` 开新会话：`parent` 记录来源；固定模组 = 组内被其他成员参考的模组；嫌疑 = 其余成员按 10.2 节在它们之间重新分组；`baseRound = true`。第 1 轮只启用固定模组：回答“还会崩”→ `found`，`groupId = null`（问题在固定模组本身，界面写它们的名字）；“没崩了”→ 对嫌疑按 10.3 节继续，每轮都带上固定模组。组里没有被参考的模组（互相参考成环）时不提供这个操作。

### 10.5 测试启动

- `launcher:launch` 接受 `{triage: true}`（不能和其他键同时出现）。主进程检查：会话处于 `running`；当前版本实例等于 `session.instanceId`；本轮所有模组都还在库里。通过后把本轮的启用列表和 `disabledDlcIds` 作为覆盖播放集交给 `service.launchGame`（`launchGame` 新增只供主进程使用的参数 `playsetOverride`，渲染层传不进来）。
- 测试启动忽略 `closeOnLaunch` 和 `trayWhileRunning`。
- 写启动记录时 `purpose = "triage"`、带 `triageId` 和 `triageRound`；退出时把 `{round, recordId, exit}` 追加进会话的 `tests`。
- `triage` 记录不参与：启动区的“上次启动”和异常退出状态、6.2 节的基准、7.5 节的归集、13.3 节的通知、游戏统计（不调用 `gamePerformance.startSession`）。
- 回答前置条件：本轮至少有一次已退出的测试启动；否则 `triage:answer` 拒绝。

### 10.6 IPC

| 通道 | preload | 说明 |
| --- | --- | --- |
| `triage:state` | `getCrashTriage()` | 当前会话或 null |
| `triage:start` | `startCrashTriage({playsetId, fromRecordId?} \| {withinGroup})` | 已有进行中的会话时拒绝 |
| `triage:answer` | `answerCrashTriage({round, crashed})` | `round` 必须等于当前轮，防止重复提交 |
| `triage:step-back` | `stepBackCrashTriage()` | |
| `triage:restart` | `restartCrashTriage()` | 返回 `{session, previous}`，`previous` 用于撤销 |
| `triage:end` | `endCrashTriage()` | 返回 `{previous}` |
| `triage:restore` | `restoreCrashTriage(previous)` | 撤销用；校验结构，只接受最近一次 restart/end 返回的会话（主进程保存它的哈希比对） |

“在原播放集中停用”由渲染层直接改播放集（5.3 节），不经过排查接口。

## 11. 命令面板与拼音（想法 7、8）

### 11.1 匹配规则

纯函数放在 `src/features/palette/match.mjs`：

- **规范化**：转小写；去掉空白和这些字符：`: ： · › - _ . , ， 、 ' " “ ” ( ) （ ）`。
- **分词**（用于“名称”匹配）：按上面的分隔符切开。
- 条目预先算出三个串：名称规范化串；首字母串 `ini`；全拼串 `py`。
  - 汉字：`ini` 取拼音首字母，`py` 取不带声调的拼音。
  - 英文词：`ini` 取首字母；全大写、2 到 5 个字母的词（缩写，如 TNO）整词放进 `ini`；`py` 放整词。
  - 数字：两个串里都整段保留。
  - 其他字符忽略。
- **判定**：查询为空 → 不匹配（显示“最近使用”）。查询规范化后含字母数字以外的字符 → 名称规范化串包含查询则命中，方式为“名称”。只有字母数字时依次判断：某个词以查询开头 →“名称”；`ini` 包含查询 →“首字母”；查询长度 ≥ 3 且 `py` 包含查询 →“全拼”。
- 播放集条目额外用“切换到{名称}”算 `ini` 和 `py`。
- **排序**：分组固定（操作、页面、播放集、模组）；组内先按方式（名称 < 首字母 < 全拼），再按条目原有顺序；每组最多 5 条。
- 测试用例至少包括原型的 5 个示例：`hh`、`hanhua`、`tno`、`qh`、`ts`（按原型数据，结果与参考图一致）。

### 11.2 条目来源

命令注册表 `src/features/palette/commands.js`：每条 `{id, group, label, sub(state), shortcut?, icon, when(state), run(ctx)}`，内容按 `features/command-palette.md` 第 3 节。页面条目来自导航表、`workshop-filters.json` 的分类、设置页的行定义（设置行需要稳定的 id，P3 拆设置页时一起加）。播放集和模组条目来自状态。索引在打开面板时建立，按标签文字缓存拼音。

### 11.3 拼音数据

用依赖 `pinyin-pro`（MIT），2026-11-30 定下（roadmap-3.md 已定事项 D3）。它能按上下文处理多音字（重庆、银行），也支持繁体字。

- **版本**：选一个发布超过两周的确切版本，用 `npm install --save-exact pinyin-pro@<版本>` 安装，放在 `dependencies`（和 `lucide-react` 一样由 Vite 打进渲染层）；`package.json` 里不带 `^` 或 `~`。实际版本写进 P4d 证据的 `notes`。
- **许可**：照 `licenses/README.md` 里 Koffi 一节的写法加一节 `pinyin-pro <版本>`，把上游的 `LICENSE` 复制为 `licenses/pinyin-pro-LICENSE.txt`。`scripts/verify-package.cjs` 已经会核对 `licenses/` 里的每个文件都打进了包。
- **加载**：按需加载（动态 `import()`），只有标签里出现汉字时才加载。加载是异步的，建立索引前先等它完成；加载失败时 `toPinyin` 返回空数组，面板只按名称匹配。

匹配函数只依赖一个接口 `toPinyin(text) → [{char, pinyin}]`，匹配测试可以注入假的实现。

## 12. 拖入导入（想法 10）

### 12.1 渲染层

- 在窗口级监听 `dragenter` / `dragover` / `dragleave` / `drop`，只在 `dataTransfer.types` 含 `Files` 时显示覆盖层并 `preventDefault`。对话框、审阅抽屉、命令面板打开时不处理。
- 拖动中按 `items[0].type` 提示（`application/zip`、`application/x-zip-compressed` → ZIP；`application/json` → JSON），多个文件时提示“一次只能拖入一个文件”。
- 松开后用 preload 新方法 `getDroppedFilePath(file)`（内部调用 Electron 的 `webUtils.getPathForFile`；Electron 32 起不能再用 `File.path`）取路径，再调用 `inspectDrop(path)`。

### 12.2 识别：`drop:inspect`（`inspectDrop(path)`）

- 输入校验：绝对路径，长度 ≤ 4096，无 NUL。用 `lstat` 判断：符号链接、快捷方式拒绝；目录必须在根目录有 `descriptor.mod`；文件扩展名（不分大小写）只接受 `.zip`、`.json`、`.hoi4`。
- 大小限制：ZIP 沿用本地项目服务的解压限制（文件数、单文件大小、总大小、膨胀比）；JSON ≤ 2 MiB；`.hoi4` ≤ 1 GiB，只读开头 64 KiB 的存档头。
- 返回结构化数据，不返回界面文案（文案由渲染层按规范拼）：

```
{ token, kind: "project" | "playset" | "save",
  file: { name, size, isDirectory },
  project?: { descriptorFound, descriptorAtRoot: boolean, name, supportedVersion, gameVersion,
              references: [{ name, inLibrary }], replacePaths: string[],
              fileCount, topDirectory, insertAfter: { modId, name } | null, limitError: string|null },
  playset?: { format: "ironclad" | "official" | null, name, mods: { total, installed, missing: [{name}], pdx: number },
              dlc: { required, missing: [{name}] } },
  save?: { header: { tag, date, version, modNames } | null, insideSaveGames: boolean,
           renamedTo: string|null, existingCampaign: { id, name } | null } }
```

- ZIP 在识别阶段只读目录表，不解压；`descriptor.mod` 在根目录或唯一的顶层文件夹里都算找到。
- 令牌：128 位随机数，只存在主进程内存里，记住路径、类型和识别时的 `lstat`（大小、mtime、ino）。10 分钟过期；同一时间只有一个，新的识别会让旧令牌失效。

### 12.3 提交：`drop:commit`（`commitDrop({token, name, options})`）

- 重新 `lstat`，和识别时不一致就拒绝（“文件在确认期间发生变化，请重新拖入。”）。令牌用后作废。
- 游戏运行时，`project` 和 `save` 的提交都拒绝（“请先退出游戏，再导入。”）；`playset` 可以提交。
- `project`：ZIP 先解压到 `drop-staging/<uuid>/`（把 `electron/mod-projects.cjs` 里现有的安全解压函数 `unzip` 导出复用），再把含 `descriptor.mod` 的那一层文件夹交给创建；拖入的是文件夹就直接用。不直接把 ZIP 交给 `projects.create`：它会原样解压，`descriptor.mod` 在唯一顶层文件夹里时内容会多一层。创建参数和现有 `importModProject` 一样：`projects.create({name, sourcePath, upstreamRef: null, baselineKnown: false})`。完成后删除临时目录。`options.addToPlayset`、插入位置由渲染层随后写播放集（5.3 节），主进程只创建项目。
- `playset`：用现有 `importPlayset` 的解析和写入，名称用 `name`；跳过 Paradox Mods 成员（P5 前也跳过）。`options.switchTo` 为真时切换过去。
- `save`：不在 `save games` 里时先复制进去（重名时加 `_1`、`_2` 后缀），再走 7.1 节的直接绑定。游戏运行时拒绝（沿用现有绑定规则）。
- 返回 `{kind, projectId?, modId?, playsetId?, campaignId?, copiedSave?, undoToken}`。

### 12.4 撤销：`drop:undo`（`undoDrop(undoToken)`）

撤销令牌 10 分钟有效。加入播放集、切换播放集都是渲染层做的，撤销时也由渲染层先改回播放集，再调用 `drop:undo`。`project`：走现有项目删除（文件进“已删除的本地模组”）。`playset`：删除这个播放集（渲染层先切回原播放集）。`save`：删除战役记录；如果存档是这次复制进来的，且大小、mtime 都没变，一并删除副本。

## 13. 桌面集成（想法 11，只在 Windows）

主进程新模块 `electron/desktop-integration.cjs`：`createDesktopIntegration({app, Tray, Menu, Notification, nativeImage, getWindow, getState, getLaunchRecords, t, platform})`。所有 Electron 对象都注入，便于用假对象做 Node 测试。

### 13.1 单实例与跳转列表

- 已有 `app.requestSingleInstanceLock()` 和 `second-instance`。新增命令行参数（严格解析，不认识的忽略）：`--ironclad-launch-playset=<playsetId>`、`--ironclad-open=mods`、`--ironclad-task=check-workshop`。首次启动和 `second-instance` 都要处理。
- `app.setJumpList([...])`：自定义分组“启动播放集”（最多 5 个，按 6.1 节最近一次启动排序），任务分组“打开模组管理”“检查创意工坊更新”。`program` = `process.env.PORTABLE_EXECUTABLE_FILE || process.execPath`（便携版每次解压到临时目录，`execPath` 不固定）。
- 跳转列表启动：先应用启动区相同的检查。检查创意工坊更新时，主进程用 Steam 条目状态判断（15.3 节），和渲染层一致。启动器原本没在运行时，窗口创建后先不显示（`show: false`），按 `features/desktop-integration.md` 第 1 节决定是否显示。

### 13.2 托盘

- 只在 `trayWhileRunning` 为真、且非排查测试启动时使用：启动成功后 `win.hide()`，创建 `Tray`；游戏退出时按 `restoreOnGameExit` 显示窗口并销毁托盘，或者保留。
- 菜单用 `Menu.buildFromTemplate`，每次弹出前重建（监听托盘的 `right-click` 后 `popUpContextMenu`）。内容和顺序按规范第 2.2 节；内存读数来自游戏统计的当前会话，没有就省略。
- 托盘图标两套：普通、带绿色圆点（运行中），新增到 `assets/`，打包清单同步。

### 13.3 通知

- 启动时 `app.setAppUserModelId("io.ironclad.launcher")`（和 `package.json` 的 `build.appId` 一致）。
- 触发：
  - 异常退出：6.1 节的退出钩子判为 `crashed` 或非零退出，记录不是 `triage`。
  - 更新完成：Steam 已连接、窗口没有焦点时每 60 秒比对一次当前实例各播放集用到的 Steam 模组的 `installInfo.timestamp`；有变化就排队，60 秒内合并成一条。
  - 可以开始游戏：当前播放集原本因为模组在下载或缺失而不能启动，现在可以启动。
- 条件：对应开关开着（3.1 节），并且窗口没有焦点或已隐藏。游戏运行期间产生的通知排队，游戏退出后发出；同类只发一条。
- 点击：主进程显示并聚焦窗口，发事件 `desktop:navigate`（preload `onDesktopNavigate(callback)`）给渲染层，参数是 3.2 节的 `{page, params}`。
- Windows 不放按钮（理由见 `features/desktop-integration.md` 第 3 节）；macOS 上可以用 `actions`，但不是目标平台，不要求实现。

### 13.4 设置

字段见 3.1 节。`trayWhileRunning` 和 `closeOnLaunch` 互斥由渲染层处理（打开一个时同时写另一个为 false），后端拒绝两者同时为 true。

## 14. 启动区余量、伪语言、界面缩放（想法 12）

### 14.1 启动按钮的上下两段

`src/shell/LaunchDock.jsx`：用 `ResizeObserver` 观察启动区内容宽度；两段文字的自然宽度用隐藏的测量元素（`visibility:hidden; position:absolute; white-space:nowrap`）取得；`主按钮自然宽 + 模式分段自然宽（不小于 56）> 可用宽度` 时加 `stacked` 类名。语言切换、缩放切换、`document.fonts.ready` 之后重新判断。

### 14.2 伪语言

- 只在 `getRuntimeInfo().packaged === false` 或浏览器预览时，在语言下拉框最后显示。选择后只替换渲染层的词典，不调用 `saveSettings`。
- 生成（`src/i18n-pseudo.mjs`，输入英文词典的每一条）：
  1. 占位符 `/\{[^{}]+\}/g` 原样保留，其余字符按表替换：`a→å b→ƀ c→ç d→ð e→é f→ƒ g→ğ h→ĥ i→î j→ĵ k→ķ l→ļ m→ɱ n→ñ o→ô p→þ q→ǫ r→ŕ s→š t→ţ u→û v→ṽ w→ŵ x→ẋ y→ý z→ž`，大写同理（`A→Å B→Ɓ C→Ç D→Ð E→É F→Ƒ G→Ğ H→Ĥ I→Î J→Ĵ K→Ķ L→Ļ M→Ɱ N→Ñ O→Ô P→Þ Q→Ǫ R→Ŕ S→Š T→Ţ U→Û V→Ṽ W→Ŵ X→Ẋ Y→Ý Z→Ž`）。
  2. 结果 = `[` + 替换后的文字 + 空格 + `~` × n + `]`，其中 L 是原文字符数，n = max(1, ⌈L × 0.4⌉ − 3)，保证总长度 ≥ 1.4 × L。
- 原型示例里个别字母的替换（“ê”）和波浪号的个数和这里不同，以这里为准。
- `test:pseudo-ui` 的判定：页面上不在 `[translate="no"]` 里、含字母或汉字、又没有被 `[` `]` 包住的文字节点都算漏翻。

### 14.3 界面缩放

- 记 s = `uiScale` ÷ 100。`uiScale` 改变时，渲染层保存设置，主进程监听设置变化：`webContents.setZoomFactor(s)`；`win.setMinimumSize(round(1000 × s), round(740 × s))`；窗口比新的最小尺寸小时 `setSize` 放大（不超过工作区）。
- 启动时在窗口 `ready-to-show` 之前应用缩放和最小尺寸，窗口状态恢复（`window-state.cjs`）也按缩放后的最小尺寸检查。
- 工作区放不下：渲染层按 `getRuntimeInfo().workArea`（3.3 节，窗口所在屏幕）禁用放不下的选项；启动时放不下就临时用放得下的最大一档，不改写设置。
- 关闭 Chromium 自带缩放，三处都要做：`setVisualZoomLevelLimits(1, 1)` 关掉触控板捏合；监听 `webContents` 的 `zoom-changed`（Ctrl+滚轮），立即恢复成 `uiScale`；Ctrl+加号、Ctrl+减号、Ctrl+0 是默认应用菜单的快捷键（窗口 `autoHideMenuBar` 只是隐藏菜单），不触发 `zoom-changed`，要在 `before-input-event` 里对这些组合键（含小键盘的加减号）调用 `event.preventDefault()`。
- 浏览器预览没有 `setZoomFactor`：预览里只保存选择，不缩放。UI 测试模拟缩放 s 时，把视口设为“窗口尺寸 ÷ s”、`deviceScaleFactor` 设为 s，布局效果和 Chromium 页面缩放相同。

## 15. 首次启动引导（想法 13）

### 15.1 是否显示

- 新建默认设置（没有设置文件）时 `onboardingCompleted = false`；读取已有文件时缺这个字段按 true 处理（老用户不显示）。
- `onboardingCompleted === false` 时渲染层显示 `onboarding` 页面，不显示侧栏和启动区。完成或跳过都 `saveSettings({launcherPreferences: {...当前, onboardingCompleted: true}})`。
- “重新运行首次启动引导”只在渲染层打开引导页，不改设置；走完再写一次 true。

### 15.2 `onboarding:snapshot`（`getOnboardingSnapshot()`）

```
{ game: { found, directory, version, source: "steam" | "registry" | "manual" | null },
  userData: { path, saveCount, descriptorCount },
  otherInstalls: [{ directory, version }],
  steam: { connected, account: string|null, subscribedCount, olderVersionCount },
  official: { found, playsets: [{ id, name, modCount, importableCount, pdxCount, lastUsedAt }] },
  recentSaves: [{ filename, modifiedAt }] }   // 最多 3 个
```

- `otherInstalls`：各 Steam 库的 `steamapps/common/Hearts of Iron IV`，加上现有游戏检测找到的其他目录，去掉当前游戏目录和已有版本实例的目录；必须含 `hoi4.exe`。
- `official` 用现有 `getOfficialPlaysets` 的结果；`pdxCount` 是来自 Paradox Mods 的成员数（导入时跳过）。
- 引导里的写操作全部复用现有接口：`selectGameDirectory`、`detectGame`、`createGameInstance`、`connectSteam`、`importOfficialPlaysets`、`saveSettings`，以及 7.1 节的 `bindCampaignFile`。

### 15.3 两个 Steam 开关

- `checkWorkshopBeforeLaunch`：渲染层从现有 Steam 状态（`getSteamState` 的条目，`downloading`、`needsUpdate`、`pending`）找出当前播放集里启用的 Steam 模组还没更新完的，启动区进入“等待更新”（`shell.md` 3.1 节），进度 = 这些条目已下载字节 ÷ 总字节。“仍然启动”只跳过这一次。主进程不拦截渲染层发起的启动；跳转列表启动由主进程用同样的规则判断（13.1 节）。
- `autoAddSubscribed`：渲染层在发现页 `subscribeWorkshop` 成功后，把模组加到当前播放集末尾并启用，压一条撤销记录（只撤加入）。Steam 客户端里的订阅不处理。

## 16. 移除 Paradox Mods（P5）

用户 2026-11-29 决定只支持 Steam 创意工坊；2026-11-30 同意删除代码，已安装的 Paradox 模组只读保留（roadmap-3.md 已定事项 D2）。分两步做：

- **界面入口**（16.1、16.3）在 P3 重做页面时一起去掉。
- **删除代码**（16.2、16.4）是 P5，排在 P4g 之后、P6 之前。

### 16.1 界面

去掉：发现页的 Paradox 来源切换和 `ModCatalog.jsx`（只服务 Paradox：`searchModCatalog`、`downloadPdxMod`）、`PdxDownloads.jsx`、`PdxSubscriptions.jsx`；设置里的 Paradox 账户 `AccountPanel.jsx`、Paradox 模组位置 `PdxStorage.jsx`、下载限速；模组库来源分段里的 Paradox（`source-filter.mjs` 不再接受 `pdx`，旧来源的模组只出现在“全部”里）；Paradox 发布入口（`PublishDialog.jsx` 只保留 Steam）。Steam 的发现页 `SteamWorkshop.jsx` 保留。P3 只是不再渲染这些组件；文件到 P5 才删除。

### 16.2 启动前置条件（P5）

`launcher:launch` 不再等待 `pdxDownloads.ready()`、`pdxRelocation.assertReady()`，不再检查 `pdxPublisher.isPublishing()`；保留 Steam 发布中的检查。

### 16.3 已安装的 Paradox 模组与旧数据

扫描时 `<用户目录>/mod/*.mod` 带 Paradox ID 的描述文件会得到 `source: "pdx"`（`launcher-service.cjs` 的模组扫描，不依赖 `pdx-*.cjs`）。设置文件里 `modReferences[].source` 继续接受 `"pdx"`，启动环境的来源同样保留 `"pdx"`，旧数据必须能读。

已安装的 Paradox 模组只读保留（已定事项 D2）：

- 照常扫描、显示、启用、排序、启动，来源显示“Paradox（旧）”。
- 没有订阅、下载、更新、修复、卸载；右键菜单只保留显示改名、复制 ID、打开目录、移出当前播放集。
- 文件不动，想删就自己到目录里删。

P3 去掉入口后就是这个样子，P5 删完代码后保持不变。任何时候都不删除、不移动已安装文件。

### 16.4 代码与打包（P5）

删除的主进程模块：`account-service.cjs`、`pdx-archive-cache.cjs`、`pdx-content.cjs`、`pdx-download-checkpoint.cjs`、`pdx-downloads.cjs`、`pdx-file-integrity.cjs`、`pdx-install-relocation.cjs`、`pdx-install.cjs`、`pdx-integrity.cjs`、`pdx-manifest.cjs`、`pdx-patch-archive.cjs`、`pdx-patch-plan.cjs`、`pdx-patch-workspace.cjs`、`pdx-publisher.cjs`、`pdx-relocation.cjs`、`pdx-repository.cjs`、`pdx-signature.cjs`、`pdx-subscriptions.cjs`、`pdx-transfer.cjs`、`pdx-vcdiff.cjs`、`pdx-xz.cjs`。

**不能删**：`pdx-patch-path.cjs`。它是通用的相对路径规范化（`normalizePdxPatchPath`、`pdxPatchPathKey`），覆盖检查 `mod-coverage.cjs`、组合快照 `playset-snapshots.cjs`、本地项目 `mod-projects.cjs` 都在用。改名为 `relative-path.cjs`（导出改为 `normalizeRelativePath`、`relativePathKey`），同步三处引用；它现在的测试在 `tests/pdx-patch-plan.test.cjs` 里，删那个文件前先把这部分用例搬到 `tests/relative-path.test.cjs`。

其他要一起改的引用（删之前用 `grep -rn "pdx\|Pdx\|account" electron src scripts tests` 逐个确认，这里只列已知的）：

- `main.cjs`：Paradox 相关的 `require`、IPC 处理和服务创建；给本地项目上游注入的 `createPdxContentService`（两处）。
- `mod-project-upstream.cjs`：`provider: "pdx"` 的分支删除，Steam 上游保留。已有项目记录里 `upstreamRef.provider === "pdx"` 仍要能读：界面显示“Paradox 上游已不支持”，检查更新按钮禁用。
- `src/ErrorBoundary.jsx` 调用了 `getAccount`，去掉这部分。
- `src/preview.js` 里 Paradox 相关的示例接口。

同时删除：对应的 IPC 和 preload 方法、`tests/pdx-*.test.cjs`（除上面要搬的用例）、`test:resume-ui`、`test:patch-ui` 和它们的脚本、`scripts/pdx-*`、CSP `img-src` 里的 `modscontent.paradox-interactive.com`。

下面这些只被 Paradox 代码使用，也一起删（2026-11-30 用 `git grep` 核对过，删之前再确认一次没有别的引用）：

- **`openpgp`**（只有 `pdx-signature.cjs` 用）：`package.json` 里的依赖和 `asarUnpack` 里的 `node_modules/openpgp/**/*`；`docs/third-party-openpgp.md`；`licenses/` 里的 `openpgp-6.3.2-*`、`LGPL-3.0.txt`、`GPL-3.0.txt`、`SHA256SUMS.txt`。
- **xz 解压**（只有 `pdx-xz.cjs` 用）：`electron/vendor/xz/` 整个目录、`scripts/vendor-xz-wasm.cjs`、`licenses/xz-decompress/`。
- **测试夹具**：`tests/fixtures/` 下的 `pdx-patches/`、`pdx-signatures/`、`pdx-vcdiff/`。`tests/mod-project-upstream.test.cjs` 也用到 `pdx-signatures/`：先删掉其中 Paradox 上游的用例，保留 Steam 上游的用例，再补一条“旧的 Paradox 上游记录能读，界面显示已不支持”的用例。
- **打包核对**：`scripts/verify-package.cjs` 里 openpgp 和 xz 的检查。Koffi、yauzl、yazl、sanitize-html 的检查和 `licenses/` 的完整性检查保留。
- **第三方说明**：`licenses/README.md` 删掉 OpenPGP 的部分（开头到“从所附源码重建”一节结束），标题改为“第三方许可”，保留 Koffi 一节和 P4d 加的 pinyin-pro 一节。

文档：`docs/pdx-*.md` 保留作历史记录，开头加一行“2026-11-29 起不再支持 Paradox Mods”。根目录 `README.md` 的功能介绍里删掉 Paradox 的条目，历史版本记录不改。`ROADMAP.md` 里 Roadmap 1 与 Paradox Mods 有关的未完成项标为“已撤销（2026-11-29 用户决定只支持 Steam 创意工坊）”，不再计为待办。

## 17. 测试与证据

### 17.1 新增 Node 测试（`tests/*.test.cjs`）

| 文件 | 覆盖 |
| --- | --- |
| `launch-records.test.cjs` | 写入、退出更新、启动时清理 running、上限裁剪、损坏文件保留、triage 不参与基准 |
| `launch-changes.test.cjs` | 6.2 节九类变化、最长递增子序列、还原内容与跳过项 |
| `mod-category.test.cjs` | 6.3 节每条规则和优先顺序 |
| `deps.test.cjs` | 6.4 节解析（别名不参与、重名不解析、纯数字 ID）、顺序问题、全面转化冲突、参考不在播放集和参考已停用两种说明、0.25.2 的 50 项夹具只产生说明 |
| `suggest-order.test.cjs` | 两种模式、稳定性、循环参考、迭代上限 |
| `undo.test.cjs` | 修订号失效、切换播放集清空、撤销后移除更新的记录、只写范围内对象、Ctrl+Z 只在之后没有别的写操作时执行 |
| `crash-triage.test.cjs` | 分组、F(s) 表、确认轮、三种回答序列、退回、从头开始、组内排查、answer 的轮次校验、测试启动的覆盖播放集和记录用途 |
| `palette-match.test.cjs` | 11.1 节规则与 5 个示例查询 |
| `drop-import.test.cjs` | 识别三种类型、令牌过期和复用、`lstat` 变化、符号链接、目录穿越和超限 ZIP、撤销 |
| `campaign-discover.test.cjs` | 发现、忽略、直接绑定的路径限制、存档头读取（文本、二进制、截断） |
| `campaign-freeze.test.cjs` | 计划、冻结、取消不留半成品、解除冻结 |
| `desktop-integration.test.cjs` | 跳转列表、参数解析、托盘菜单重建、通知条件、排队与合并 |
| `settings-preferences.test.cjs` | 3.1 节字段校验、默认值、旧文件按 true 读取引导、互斥拒绝 |
| `i18n-pseudo.test.cjs` | 占位符保留、长度 ≥ 1.4 倍、括号 |
| `relative-path.test.cjs` | P5：从 `pdx-patch-plan.test.cjs` 搬来的路径规范化用例 |

`tests/i18n.test.cjs` 先改为递归扫描（2.3 节）。

### 17.2 UI 脚本（`scripts/test-*-ui.mjs`，加进 `package.json`）

新增：`test:shell-ui`（导航、启动区各状态、断点）、`test:changes-ui`、`test:deps-ui`、`test:undo-ui`、`test:triage-ui`、`test:palette-ui`、`test:drop-import-ui`、`test:onboarding-ui`、`test:pseudo-ui`、`test:scale-ui`。现有脚本按新结构更新选择器，断言的行为不变。

无界面浏览器默认用 Edge（`TEST_BROWSER_CHANNEL` 默认 `msedge`）。在 macOS 上设 `TEST_BROWSER_CHANNEL=chrome`。

### 17.3 外观核对

每个页面、每个参考状态在 1320×900 截图，和 `docs/ui-refactor/reference/png/` 对应图片并排人工核对（字体差异除外），再加 1000×740 的截图检查有没有横向滚动和截断。截图存进证据目录。

### 17.4 证据

- 每个阶段写 `test-results/roadmap-3/<阶段>/verification-summary.json`，阶段名小写（`p0`、`p1`、`p2`、`p3`、`p4a` … `p4g`、`p5`、`p6`）：

  ```
  { phase, version, date, passed: boolean,
    node: { total, failed },
    ui: { "<脚本名>": { passed, failed } },
    screenshots: { dir, compare: "compare.html 的路径", reviewed: ["已人工核对的参考状态"] },
    build: boolean, desktop: boolean | "未验收", package: boolean | null,
    notVerified: [{ check, reason }],
    firstFailures: [{ check, log, fix }],
    notes: [] }
  ```

- 阶段结束升了版本时，再按现有惯例写一份 `test-results/<版本>/verification-summary.json`，内容相同。`test-results/` 不进版本库，所以进度以 roadmap-3.md 的“验证记录”为准。
- 第一次失败的日志也要保留，并写明怎么修的；只改测试的地方要说明为什么。
- 不能执行的检查（例如环境不允许运行 Electron、没有 Windows 实机）记为“未验收”，不能用模拟测试代替。
