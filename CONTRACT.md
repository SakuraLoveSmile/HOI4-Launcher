# IRONCLAD backend / desktop contract · 0.41.0

0.41.0 多语言余量与界面缩放（Roadmap 3 的 P6）。`launcherPreferences` 新增 `uiScale`（90/100/110/125，其它值报错）。新增 `electron/ui-scale.cjs`（四档系数、最小尺寸 1000×740 乘比例、工作区回落、Ctrl/Cmd 缩放键判定）与 `src/i18n-pseudo.mjs`（同形字母替换、占位符保留、方括号与波浪号补到 1.4 倍）。主进程在首次 `launcher:state` 时应用 `setZoomFactor` 与最小尺寸，`setVisualZoomLevelLimits(1,1)` 关闭捏合，`zoom-changed` 与 `before-input-event` 拦住 Ctrl+滚轮与 Ctrl±/0。伪语言只在开发版与预览出现，不写设置文件。

0.30.0 修按实际使用中发现的问题，未改 IPC 名称、参数、磁盘格式与安全检查。
窗口关闭时保存尺寸、位置与最大化状态到 `<userData>/window-state.json`
（`version:1`，最大 4 KiB）；启动时恢复，记录损坏、字段越界或矩形不再接触任何当前
显示器工作区时回退默认 1320×900。窗口尺寸/位置事件按 400 ms 去抖，保存失败只写日志。
页面切换滚回顶部；筛选后列表滚动位置归零。切换播放集不再等待整盘重扫：设置保存后
先用服务返回的设置渲染，派生诊断在后台重扫完成后再应用，过期的重扫结果被丢弃。
发现页把 Paradox Mods 目录放到最前并加封面（CSP `img-src` 增加
`https://modscontent.paradox-interactive.com`，与主进程既有的封面 URL 白名单一致），
本地下载与账号订阅面板移到列表下方；加载中不再显示“0 个结果 · 第 1 / 1 页”，
目录工具栏里的“Steam 创意工坊”入口保留。模组行的序号/上下移列由 26 px 放宽到
34 px，不再裁掉箭头。内容指纹不再逐文件重走祖先目录链：每个模组的 `pathChain`/
`checkChain` 各一次、树内目录仍前后两遍核对、逐文件只比对父目录身份，本机 26 个
模组的指纹由 41.3 s 降到 4.4 s，绑定战役 42.7 s → 4.6 s，校验语义（链接/硬链接/
替换/新增文件均判为不可核实）保持不变。Steam 创意工坊在标签页/筛选/排序/搜索变化时
把视口移回结果顶部，加载中显示“正在读取工坊…”而不是“0 个结果”；订阅只在有下载任务时
每 5 秒重读，其余在挂载、窗口获得焦点与手动刷新时读取（本机 363 个订阅一次 2 s，原先
会与点击共用原生队列）。主进程新增只读的 `getUserDataPaths()`（仅 `found` 与解析后的
`userData`），供 `pdx-storage`/`pdx-downloads` 的目录回调使用：此前它们调用全量
`getState()`，等于每次 1.2 s 轮询都重扫模组库并 shell 一次 `tasklist.exe`，空闲主进程
CPU 55%；改后 1%，`pdx-storage:state` 800 ms → 12 ms。模组管理页的视图设置（来源标签、
状态筛选、排序、两个搜索框、简化显示）改为会话级记忆，离开页面再回来不再重置；两列模组
列表改用 roving tabindex：每列只有一行进入 Tab 序列，行内用 `↑ ↓ PageUp PageDown Home End`
移动，将该页的 Tab 停靠点从 459 降到 356（398 个模组时从左栏搜索框 11 次 Tab 可达右栏，
此前按 400 次也到不了）。`全部停用` 由即时执行改为就地展开 `role="alertdialog"` 确认，
写明受影响模组数；确认前不改动任何启用状态，模组顺序在任何一步都不变。页面级视图设置
（筛选标签、排序、搜索词、页码、工坊标签页与分类）统一由 `useRememberedView` 保存为
会话级记忆：切页保留、重启回到默认，涉及模组管理、DLC 管理、Paradox 目录与 Steam 工坊
四处；DLC 页的 `停用筛选结果` 同样改为就地确认并写明受影响数量。跨 Mod 覆盖检查的
“未完成检查”提示改为折叠的计数摘要（`涉及 {0} 个 Mod、{1} 条说明`），明细仍逐条保留、
展开即见：此前 26 模组播放集会铺 14 行，把证据列表推到 832 px 之下。提示条改为
`pointer-events: none`、仅关闭按钮保留 `auto`：它原本会吞掉身后控件的点击，连点两个 DLC
时第二次点不中。禁用的“启动游戏”在页面没有解释性横幅时，于按钮旁给出真正的阻塞原因
（`aria-describedby="launch-blocker"`）；有横幅时不重复同一句话。“创建二改项目”的来源
模组下拉在可作来源的模组超过 40 个时附带搜索框（名称/原名/工坊 ID 子串匹配）；筛选后
**当前选中项始终保留在列表中**并提示“当前选择不在筛选结果中，仍会作为来源”——否则原生
`<select>` 会退回占位项，而表单仍持有旧 ID，出现“显示未选择、实际用旧来源创建”的情况；
筛选逻辑在 `src/source-filter.mjs`。`本地文件夹`/`模组 ZIP`/`项目备份` 三档导入来源各有一句
说明“点创建后会打开选择框、原件不会被修改”，本地来源不再显示只对工坊有意义的 Steam 提示
（该提示仍保留在“已安装模组”一档）。封面缓存改为按 `mod.id + picture + 目标尺寸` 键控，
仅在显式“刷新资料”时失效：此前以模组对象为键，而切播放集会重新扫描并生成新对象，导致
每次切完再进模组页都要重读、重解码 372 张封面；同时列表徽标（渲染 46 px）改用 128 px
副本、详情页保留 512 px。后台轮询统一走 `src/polling.mjs` 的 `createPoller`：任务进行中用
原间隔（700–1500 ms），空闲时退到 8–12 秒，用户操作后 `kick()` 立即回到快节奏；覆盖
`pdx-storage`、PDX 下载、启动器更新、本地项目与 Steam 缺失补齐五处，空闲 IPC 从每 8 秒
7–15 次降到 0–2 次，30 秒空闲主进程 CPU 1.6% → 0.4%。DLC 网格同样改为 roving tabindex
（`src/grid-nav.mjs`）：42 个开关原本是 42 个 Tab 停点，现在网格内只保留一个，方向键按
**实测列数**移动（1320 px 两列、1100 px 单列），`Home`/`End` 直达首尾。本地模组的文件夹名
规则前移到输入框旁（`src/mod-folder.mjs`）：输入时逐条给出具体原因并设 `aria-invalid` /
`aria-describedby`，非法值无法提交——此前对话框只查非空，按完按钮才在右下角提示条里看到
一句不指向字段的总述。前端规则与 `electron/mod-authoring.cjs` 由
`tests/mod-folder.test.cjs` 逐例比对。导入播放集 JSON 的解析错误改为显示在对话框内的文本框
下方（`#playset-json-error`，配合 `aria-invalid`/`aria-describedby` 并回焦文本框），编辑内容
即清除；此前错误只出现在对话框外约 114 px 的提示条里，焦点掉到 `<body>`。模组页的
“加入筛选结果”在会加入多个模组时把数量写进标签（`加入 {0} 个模组`），达到 10 个即就地
确认（`role="alertdialog"`，说明会影响哪些成员）；此前一次点击可把 349 个模组加入并启用，
按钮上没有任何数字。规则在 `src/bulk-add.mjs`。删除播放集的确认写明会一并删除的模组数与
启用数；覆盖检查在标题栏显示本次要检查的已启用模组数。测试侧新增
`scripts/preview-server.mjs`：等待 `vite preview` 必须看到 Vite 的 `Local:` 标记，失败日志
立即抛出（失败信息里同样含有 `127.0.0.1:<port>`，旧写法会把“起不来”当成“已就绪”），
并提供 `freePort()` 让端口由系统分配；全部 19 个 UI 脚本共用该判定，并由
`tests/preview-server.test.cjs` 扫描 `scripts/*.mjs` 阻止旧写法回退。渲染进程在窗口**失焦后重新
获得焦点**时调用一次既有的 `rescan()`（ticket 去重、不占 busy 锁），以便 Steam/官方启动器在
同一 user-data 目录里的改动可见；窗口内派发的 `focus` 不触发扫描。DLC 页的标题区显示当前
DLC 开关的来源（“跟随游戏自身的开关”或“使用自己的选择”），判定在 `src/dlc-source.mjs`：
`disabledDlcIds: null` 表示跟随，任何数组（含空数组）表示该播放集自行保存——第一次切换
就会永久脱离跟随，此前页面对此没有任何提示。启动流程的两类失败各有完整句子：读不到
`dlc_load.json`（目录/权限异常）与首次写入失败（只读或被占用）——此前前者把原始 errno
（`EISDIR: illegal operation on a directory, read`）直接交给用户，后者声称“已恢复原有配置”
却什么都没恢复。消息必须是整句而非“句子 + 提示”拼接：
`translateMessage` 只翻译完整已知字符串，拼接会让非中文界面显示中文。启动成功但游戏随后
退出时，`launchStatus.lastExitCode` 现在会被渲染层读取并换算成可读提示（`src/launch-exit.mjs`）：
Windows 的 NTSTATUS（无符号与 Node 可能给出的有符号两种形态）映射到访问违例/缺 DLL/栈溢出
等原因，普通非零退出单独措辞；此前该字段只写不读，游戏闪退后界面与点击前完全一样。
渲染层在 `#root` 下挂了 `ErrorBoundary`：单个组件抛异常此前会让 React 卸载整棵树，窗口变成
纯黑（实测 `bodyLength: 0`），现在显示错误原文与“重新载入界面”按钮，已保存的播放集与设置不受
影响。永久性异常按崩溃次数递进（第 1/2/3 次文案不同，第 3 次起明确说“重新载入无法修复，请
重启并反馈”），计数在 `sessionStorage` 里跨 reload 保留、窗口存活 20 秒后清零；文案放在
`src/render-crash.mjs` 而不是 JSX 里，因为它不能依赖 i18n provider——provider 本身可能正是
失败原因。全新配置的语言按操作系统初始化（`electron/system-language.cjs` + `app.getLocale()`）：
此前一律写死 `zh-hans`，德语/英语/日语系统的新用户打开都是中文首屏；已有配置里存过的语言
永远优先。内置的“默认预设/默认版本”名称在未改名时可翻译（`src/default-names.mjs`），改名后
显示用户原文。保存类操作结束后会恢复键盘焦点（`src/focus-keep.mjs`）：所有会保存的控件都写成
`disabled={busy}`，而禁用的元素无法持有焦点，焦点掉到 `<body>` 后不再回来——实测语言选择器、
启动模式选择器与 DLC 开关三处都如此，鼠标用户察觉不到但键盘用户每步都要重新 Tab。恢复只在
焦点确实掉到 `<body>` 时进行，用户已移到别处就放弃；路径用元素索引记录（不能用“同标签序号”，
那与查找时的口径不一致）。播放集的加载顺序用相对移动 + 写入合并（`src/member-order.mjs`）：
按钮按下后从**当前最新顺序**计算（不再用渲染时捕获的下标），连续按键先在本地乐观更新并合并成
一次保存。此前 20 次连按只有 5 次生效（间隔 120 ms），且完全静默。批量启用与批量加入共用
同一条规则（`src/bulk-add.mjs` 的 `bulkAddState`）：数量写进标签、超过十个先确认——此前
“启用筛选结果”两样都没有，一次点击会启用 395 行。DLC 面板同一缺口也已统一：两个方向都写数量、
超阈值先确认。启动写入会在目标旁留 `.ironclad-backup-*`，此前从不清理（真机已积 13 个），现在
每个目标只保留最近 5 个，按可字典序排序的 ISO 文件名取最新。诊断日志的成功事件排除列表**从
`passiveChannels` 派生**（保留 `window:` 事件）：此前两份列表手工维护、漂移 14 项，真机日志
64% 是轮询且零错误记录。渲染层崩溃经 `diagnostics:renderer-error` 单向上报，主进程只接受
≤800 字的字符串、落盘前替换绝对路径、动作名固定。缓存维护沿用“先备份再清理”的前提，因此
“清理”本身不释放磁盘空间（同盘移动）；备份删除现在可用（`maintenance:delete`），但只允许删
`restored` 与“仅含可重建缓存”的备份，含用户内容的备份一律拒绝并给出原因。本地模组删除此前
把内容移进 `ironclad-mod-trash/<uuid>` 后既不显示位置也没有任何列表/恢复/清空操作（一个 12 MB
的模组就留 12 MB），现在通过 `mods:trash`、`mods:trash-restore`、`mods:trash-delete` 提供
列出、恢复、彻底删除；恢复前校验全部目标位置，任一被占用就整体拒绝。`ironclad-mod-trash`
已加入缓存清理的保护名单。工坊的订阅/取消订阅/下载动作成功后**异步补读一次启动器状态**：
此前只更新 Steam 状态，而“文件缺失”来自启动器状态，导致取消订阅确认框承诺的“已有预设会
提示缺失”要等用户手动刷新才成立。两条取消订阅路径的语义差异（工坊页保留引用、右键删除移除
引用）是刻意的。Paradox Mods 目录页的每张卡片自己报告下载状态（`src/catalog-card.mjs`）：
下载面板在整个网格下方（18 个结果时位于 y≈2261），此前点“下载并安装”后唯一的可见反馈是所有
按钮变灰。Paradox 目录的搜索框保持提交式（打字不发请求），但任何重新查询（改排序、翻页）都会
先采用框里可见的文字、换查询即归零页码，并在有未生效文字时明确提示（`src/catalog-search.mjs`）：
此前搜 `kaiser` 后改成 `rome` 再改排序，请求仍用 `kaiser` 而框里显示 `rome`。模组库空状态按实际
成因点名（`src/library-empty.mjs`）：此前三个筛选（名称/来源/状态）任一造成空列表时都提示
“试试其他名称，或切换模组来源”，状态筛选下这两个操作都无效，且现场无法清筛选。播放集命名在
界面层去重（`src/playset-name.mjs`）：复制时建议空闲名、重名禁用保存并说明原因——此前复制预填
当前名字使“复制 + 创建”必然重名，重命名也接受已有名字。删除当前播放集时，对话框与提示条都点名
后继播放集（`src/playset-delete.mjs`）：此前会静默切到列表第一个，实测“自用”（3 个模组）被
“原版”（0 个模组）顶替而界面只说“播放集已删除”。两条导入通道也复用同一套命名规则
（`src/playset-name.mjs`）：此前导出再导入会得到两个同名播放集，连导 3 次得到 4 个。DLC 页的
空状态也按实际成因点名并给「清除筛选」（`src/library-empty.mjs`，与模组库同一判定）：此前全部
已启用时点「已停用」把网格筛空，提示却是“配置游戏目录并完成 Steam 下载后，刷新本地资料”。
游戏统计的游玩备注按会话 id 保留草稿（`src/note-drafts.mjs`）：此前写备注后切换记录会无提示
丢失，未保存时现在会写明“切换记录不会丢失”。战役档案按版本实例隔离，被跳过的记录会计数并在
空状态说明“另有 N 个战役档案属于其他版本实例”：此前切换版本会让列表无声变空并建议用户重新
绑定（而绑定会被拒绝）。本地项目（二改）新增带安全边界的删除：工作区与注册文件先移进
“已删除的本地模组”、仍在播放集中使用时拒绝——此前项目一旦创建就无法在启动器里去掉（模组带
projectId 使右键删除永远禁用，项目子系统也没有 delete）。组合快照的取消副本也可清理了
（`snapshots:discard`）：此前取消留下的未完成目录永远删不掉（实测一次 56.6 MB），且目录攒到
501 个时 `list()` 直接抛错让整页打不开；现在列表超限只截断并提示，`discard` 只删“没有有效记录”
的目录、遇链接即中止。覆盖检查重查失败时保留旧报告并注明“下面仍是上一次检查的结果”：此前
`setReport(null)` 写在 await 之前，取消一次就丢掉正在看的结果；证据文件消失也统一成
“证据文件已变化”，不再把带绝对路径的原始 Node 错误抛进对话框。启动器更新的缓存现在会在检查时
清理（`electron/launcher-updater.cjs`）：只回收有收据且大小/哈希吻合的安装包，外部改过的文件
保留；此前三次安装留下 9 个文件和 3 MB（真实安装包约 111 MB），程序旁边还会留下暂存副本。
游戏自动检测失败时提示条直接显示警告，不再误报“本地资料已刷新”（成功提示由结果决定）。
窗口状态落盘写入重入时会保留新来的矩形，不再丢掉最后一次窗口位置。启动器更新安装日志可以在
退出前打开查看。验证：
Node 1756 项、常规界面 76、播放集 47、播放集命名 13、播放集删除 5、播放集导入 4、
DLC 空状态 11、DLC 搜索清空 7、游玩备注 13、战役跨版本 7、二改项目删除 10、快照残留 8、快照阶段 5、覆盖重查 7、更新缓存 6、
自动检测 4、窗口状态重入 1、紧凑首页 27、模组右键菜单 43、覆盖检查 17、Steam 工坊 92、
Paradox 目录搜索 15、模组库空状态 9、本地项目 17、启动器更新 28、缩略图、语言、
PDX 恢复与补丁界面、隐藏 Electron smoke、桌面工作流 11 与生产构建通过。测量见
[0.30.0 体验整理](docs/launcher-experience-0.30.md)。

0.28.0 adds `update:state/check/download/cancel/install/releases`, exposed only
through the named preload methods. Main owns the fixed GitHub repository, update
cache and portable executable path; renderer supplies no URLs, paths or PIDs.
Stable releases must be newer than the current version, with a matching portable
asset and SHA-256 metadata. Downloads verify exact size and digest; installation
rechecks the bytes and stages beside the portable executable before quit.
An installation reserves all mutation IPC, rejects existing work and a running
game, and exits only after the hidden helper successfully spawns. The helper
waits for exit, retains the original executable and attempts rollback on failure.
Development builds offer manual replacement. See [updates](docs/launcher-updates.md).

Mod context menus now route an installed source ID to the existing project
creation dialog. Creating the independent project still requires form submission,
with the baseline unknown by default. Source files and playset state are preserved.

0.27.0 adds campaign records, complete enabled-Mod content snapshots, coverage
evidence, performance comparisons and a compact home. Main owns all filesystem
paths. Renderer IPC accepts generated record/report/evidence IDs; campaign binding
uses a native picker constrained to the active instance's local `save games`.
Campaign environments capture game version, ordered enabled Mods, content digests,
DLC and effective game options. Binding creates a verified save backup. Continue
requires a fresh review token bound to record bytes, current configuration and a
ten-minute deadline. Save restoration preserves the current bytes before replacing;
configuration restoration creates a new playset. It does not restore Mod content.

`campaigns:state/progress/cancel/bind/update/review/review-current/accept/restore-config/backup/restore-backup/folder`
expose only their corresponding preload methods. Campaign data and backups live
under userData/campaigns. Reviews and copy operations are cancellable; updates use
exclusive installation, retained previous bytes and conflict detection.

`snapshots:state/progress/cancel/create/verify/restore/folder` store the actual
enabled content and external descriptors under userData/playset-snapshots/UUID.
Only a verified `snapshot.json` commit makes a snapshot complete. Disabled members
retain references only. Restoration verifies all bytes, creates independent local
projects with pinned revisions, journals progress, then atomically selects a new
playset. Source Mods, playsets and snapshots are preserved. Limits are 4 GiB per
file, 20 GiB/100000 entries per Mod, 100 GiB/200000 entries per snapshot. Copy and
verification can be cancelled; project creation and final commit cannot.

`coverage:scan/progress/cancel/evidence` scan trusted active directory/ZIP sources
with bounded file, text, archive and output budgets. Groups cover same-path,
replace-path, event-id and focus-id, with one-based playset order, source path,
line and optional declaration/affected role. Missing or unreadable sources yield
explicit partial results. Only the newest report can serve evidence, and config,
descriptors and file identity are rechecked before returning escaped excerpts.
Results establish possible overlaps, not load winners, prerequisites or compatibility.
File work and launch/config changes share the existing main-process exclusion gate.

Performance sessions now have optional validated `environment.json` and independent
`annotation.json` sidecars. Environment capture uses effective launch settings and
DLC, leaving Mod content unverified during ordinary launch. Capture failure does
not prevent launch. `setGamePerformanceNotes(id,notes)` and
`compareGamePerformance(beforeId,afterId)` use performance:notes/compare; notes are
limited to 4000 characters and never logged. Comparison returns validated context
differences or an explicit unavailable result for legacy/missing context. Read
state stays lightweight; collectors never rewrite either sidecar. Charts align
elapsed time, preserve gaps and show summary B minus A without inferring simulation
speed. See [five improvements](docs/five-improvements.md).

Optional global `launcherPreferences.homeLayout` accepts `full|compact`; absence
retains the existing full home without rewriting old settings on read. Every
preference update preserves the other fields. Compact home fetches campaign and
recent-session metadata independently, handles stale responses and read failures,
and routes continue through the same full review. Its configuration summary does
not hash actual Mod files. UI layout/language/close preferences are excluded from
game environment comparisons.

0.26.0 adds game performance records. A successful launch returns a compact
`performanceContext` snapshot of game version, instance, playset, enabled mod count
and launch mode. Main starts statistics only after launch has committed, treating
all collector failures separately from game launch. No renderer can submit a PID
or executable path. A detached, hidden Windows x64 .NET collector samples only the
launched process every five seconds and finishes when that process exits. It runs
from a verified persistent copy so portable extraction cleanup and closing the
launcher do not stop collection. Process executable and creation time bind identity.

`createGamePerformanceService({storageDirectory,monitorPath})` exposes main-only
`startSession(input)`, plus `getState()`, `getSession(id)`, `setEnabled(boolean)`.
Renderer methods `getGamePerformance`, `getGamePerformanceSession`, and
`setGamePerformanceEnabled` use protected performance:state/session/enabled IPC.
Read IPC does not generate diagnostic events. The global preference defaults on,
affects future launches only, and lives under userData/game-performance separately
from instance settings. Histories capture immutable launch context; the latest 100
are indexed without deleting older directories. Trend sampling is bounded and
progressively compacted; displayed details contain at most 1200 points, retaining
full-session aggregate peaks. CPU is normalized across all logical processors and
averaged over valid time; working set and private committed bytes are distinct.
Missing metrics remain null. Completed, interrupted, unavailable, stale and active
states are distinct. FPS, GPU and simulation date progress are not measured.
Compaction conservatively retains per-metric nulls; summaries remain independent.
Before replacing corrupt index/settings files, their exact bytes are durably
backed up and verified under corrupt-backups; backup failure prevents replacement.
See [game performance](docs/game-performance.md) for lifecycle, storage and checks.

0.25.2 preserves descriptor `dependencies` as author-declared load order or
compatibility references. Names alone do not prove required prerequisites; state
retains the legacy `missingDependencies` field as an empty array. Overview, library,
playset and detail views no longer show missing-dependency warnings from these
strings. Details label them as load order references and direct users to the
author's instructions for requirements. No remote dependency discovery, automatic
enabling, descriptor rewrite or launch-order change is introduced. Missing enabled
members and unavailable pinned revisions retain their existing launch guards.
See [dependency warning fix](docs/mod-load-order.md).

0.25.1 resolves cover MIME from validated image bytes, including image-extension
mismatches. Missing pictures use bounded conventional root thumbnail candidates;
extensionless safe paths also try supported suffixes. Explicit sources retain
precedence in directories and ZIPs. Scanned presentation state may expose a resolved
picture candidate without rewriting source metadata. Cover-only PNG/JPEG parsing
discards data after the validated end marker before forwarding bytes; the shared
validatedRaster API retains strict trailing-data rejection. Static WebP supports
bounded C2PA metadata. Explicit Workshop install refresh retries failed cover URLs;
ordinary state polling does not. See [cover behavior](docs/mod-thumbnails.md) and
test-results/0.25.1/verification-summary.json for verification and local audit.

Mod context-menu behavior is defined in [mod context menu](docs/mod-context-menu.md).
Both playset columns expose the same nine actions, guarded by current source,
membership, capability, busy and running-game state. Settings add per-instance
`modDisplayNames: {[modId]: {name,kind:"custom"|"translated"}}`, with trimmed
1–128-character names and at most 10000 entries. Legacy settings receive an empty
map. State mods expose `originalName`, `displayNameKind`, `canDeleteLocal` and
`canDelete`; `name` is the presentation alias when present. Dependency matching,
launch and playset exchange retain source metadata rather than the alias.

Version instances are defined in [version isolation](docs/game-instances.md).
Settings normalize to schema 3 with `gameInstances` and
`activeGameInstanceId`. Existing top-level gameDirectory/launchMode/playsets/
activePlaysetId/disabledDlcIds/gameOptions/modDisplayNames remain the active projection, synchronized
to its instance on every save. launcherPreferences remain global. Legacy schemas
are migrated in memory to the non-isolated `default` instance without rewriting on
read. Instance changes are atomic and preflight the candidate state before saving.
The settings excerpt below documents the retained active projection; instance
records also persist their full profile snapshots in the schema-3 document.

The service adds createGameInstance({name,gameDirectory}), switchGameInstance(id),
renameGameInstance({id,name}) and removeGameInstance(id), each returning State.
The preload exposes the same methods except createGameInstance accepts only {name};
main selects its gameDirectory via native dialog and cancellation returns null.
Named IPC channels are instances:create/switch/rename/remove. Ordinary saveSettings
rejects gameInstances/activeGameInstanceId patches. All instance IPC reserves the
existing directory-change gate and rejects a running/starting game, active file
operations or recovery. Profiles are limited to 50 including the undeletable default;
names are trimmed 1–128 characters, identities are UUIDs.

New instances start with empty playsets and their user directory is derived only in
main service from settingsPath's parent/game-instances/<id>/user-data. All scanning,
authoring, loadouts, options, saves, cache and installed PDX registrations use this
directory. Launch adds one `-userdir=<absolute forward-slash path>` argument for
isolated instances, rejecting conflicting metadata arguments before game-file
writes. The default retains userdir.txt behavior. Removal only drops the record and
switches an active removed instance back to default; its files remain. A paused PDX
download resumed under another instance throws USER_DATA_CHANGED without modifying
its checkpoint/status/journal; switching back allows resume.

Local Mod projects, selective upstream merging, project history/backup and fixed
project versions are defined in [Roadmap 2 contract](docs/roadmap-2-contract.md).
The project service owns local identity and immutable snapshots; upstream adapters
capture independent candidates. Desktop paths come from native dialogs or verified
sources. Launcher source guards use the internal getSourceState scan to avoid
project-queue re-entry. These additions do not complete Roadmap 1 acceptance.

`createLauncherService({settingsPath,documentsPath,steamRoots?,spawnProcess?,processProbe?})` is exported by `electron/launcher-service.cjs`. Mutations serialize; injection seams never cross IPC. Game user directory resolves official metadata and userdir.txt.

## Settings and state

```js
{schemaVersion:3,gameDirectory:"",launchMode:"normal",activePlaysetId:"default",
 playsets:[{id:"default",name:"默认预设",modIds:[],modOrder:[],
   disabledDlcIds:null,modReferences:[],origin:null,unmappedDlcIds:[]}],
 disabledDlcIds:null,gameOptions:{},modDisplayNames:{},
 launcherPreferences:{closeOnLaunch:false,language:"zh-hans"}}
```

modOrder retains disabled members; modIds is its enabled ordered subset. References are {id,name,source,remoteId,version?}; source is local/workshop/pdx. Null DLC selection inherits existing game state; [] enables installed DLC. Unknown DLC and unavailable required PDX revisions block launch. Names are 1–128 characters; retain at least one preset.

The 0.22 renderer exposes these existing playsets in a two-column workspace. Library membership uses modOrder, independently of enabled state. Search and library sorting never mutate member order; filtered member arrows and drag use full-list positions. Switching activePlaysetId refreshes scanned state to reflect the newly selected pinned Paradox revisions. Existing schema and IPC remain unchanged. See docs/playsets.md.

getState returns settings/game/mods/paths/warnings/launchBlockedReason/launchStatus/dlc/gameOptions/continueGame. Reads never launch or change game settings. Initial game detection can create IRONCLAD's own settings.

launcherPreferences is replaced as a complete nested object; spread existing fields when changing language, closeOnLaunch or homeLayout. Missing legacy language normalizes in memory to zh-hans without changing gameOptions.language or game files. Settings accept the official 12 codes: en/de/es/fr/ja/ko/pl/pt/ru/tr/zh-hans/zh-hant. UI catalogs in 0.11 cover all 12; previously saved valid codes now select their own catalogs. Unknown codes fall back to English for display but are still rejected by settings validation. src/language-info.json is shared by native and renderer labels and ships with all locale JSON. Each dictionary has the complete 1486-key baseline in 0.16, adding 30 keys to the historical 0.15 baseline of 1456. See docs/launcher-i18n.md.

## Service methods

- getState(), detectGame(), saveSettings(patch); save returns normalized settings.
- setModDisplayName({modId,name,kind}), resetModDisplayName(modId) → State. Named IPC is mods:display-name/reset-name. Only current scanned IDs can gain aliases; reset removes the active instance's mapping. Deletion retains aliases for later reinstall. No source descriptor is renamed.
- getLocalizedModName(modId) → {name:string|null} is desktop-only, routed to mods:localized-name. Existing CJK source names are reused; Workshop queries request Steam's schinese title, connecting explicitly if needed. Other sources or missing Chinese titles return null for manual input. The renderer always reviews an editable value before saving; no external translation service is used.
- updateMod(modId), deleteMod(modId) are desktop-only, routed to mods:update/delete. Main resolves the current scanned source and binds asynchronous operations to the active instance/user directory. Workshop update requests normal-priority download; PDX update uses the current playset pin and existing coordinator. Local/project updates are rejected. Workshop delete unsubscribes shared Steam content; PDX delete requires successful managed uninstall in this user directory and preserves recovery backups; independent local deletion uses the recycle transaction below. Successful removal clears modIds/modOrder/modReferences from all playsets in the current instance, retaining aliases. Unmanaged PDX, external/shared/unsafe local sources and projects reject deletion. Busy storage/publication/download/project/migration/recovery gates and game-running guards remain enforced; renderer paths are never accepted.
- getModThumbnail(modId) → null | {dataUrl,mime,width,height}; accepts only an ID registered by the current state scan, never a renderer path. Reads the descriptor's relative picture or bounded conventional thumbnail fallback from a verified local directory or ZIP without network or extraction. Missing, unsupported, changed and invalid sources return null. Matching source snapshots survive background scans; changed sources are re-registered on refresh. The main IPC is mods:thumbnail. See docs/mod-thumbnails.md.
- getLaunchStatus(), launchGame({resume?}); uses official arguments and adds --continuelastsave for resume. Validates current files before a backed-up transaction across options/loadout/generated descriptors. Process-creation failures roll back, later game crashes do not.
- getOfficialPlaysets(), importOfficialPlaysets(ids) → {state,importedCount,warnings}; consistent SQLite/WAL snapshot without original writes.
- importPlayset(text) → State; exportPlayset(id) → {document,omittedLocalMods}; official JSON ≤4 MiB, disabled/missing members/pins preserved, no automatic subscriptions.
- getCachePlan(), listCacheBackups(), clearCache(targetIds), restoreCacheBackup(id); fixed target plans, backup journals, running-game guard.
- createLocalMod(input), getLocalModMetadata(id), updateLocalModMetadata(id,input); mutations return {mod,state}. Fields name/folder/version/supportedVersion/tags/description; updates may be partial, folder cannot change. Main resolves IDs and rejects subscription-content edits.

## Other services

- mod-removal: canRemoveLocalMod({userData,mod,mods?,fileOps?}) → boolean; removeLocalMod({userData,mod,mods?,commit?,fileOps?}) → {backupDirectory}. Main-only inputs and injection seams never cross IPC. Only ordinary direct mod/\*.mod registrations and independent content inside the same mod directory are eligible; root/shared/external/project content, links, junctions and redirected ancestors fail closed. Actual removal scans all on-disk registrations and rechecks descriptor binding, file identities and ancestry. Content and registration move to userData/ironclad-mod-trash/<UUID>/ as content or archive.zip and registration.mod, with a synced schema-1 manifest of time, modId, userData and originalPath/backupName entries. The settings commit follows file moves; failure rolls back without replacing concurrent files, retaining recoverable content and reporting its path if incomplete. No automatic restore or recycle garbage collection is implemented.
- display-service: native display modes with hidden subprocess/timeout/cache.
- news-service: getNews({refresh?}) → {items,source,fetchedAt,error}; public official Steam announcements.
- mod-catalog: search({query,sort,page}) → {items,page,pageSize,totalCount,totalPages,source,fetchedAt,error}; 0-based pages of 12, query ≤120 characters, best/recent sorts. Cache keys contain all query conditions.
- account-service: login/getAccount/logout/cancelLogin return {status,account:{id,email,displayName}|null,remembered,canRemember,notice}. Password/digests/tokens never return to renderer. Only system-encrypted refresh tokens persist. Restricted authenticated request is main-process-only, with no IPC exposure.
- steam-workshop: injected client factory; only connect initializes App ID 394360. getState cannot initialize SDK. Once SDK/app/account validation succeeds, initial subscription read failures retain connected/account with a refresh warning; later reads can recover without reinitialization. browse uses 1-based pages of 50. subscribe/unsubscribe/download verify consumer game and ID; download priority false.
- Workshop items expose hasChineseContent (a text/tag heuristic), plus optional previewUrl (allowlisted HTTPS Steam CDN), updatedAt (Unix seconds), subscriberCount (safe nonnegative integer), and bounded tags. Missing/invalid metadata is omitted. browse validates categories and sort IDs against src/workshop-filters.json and forwards category/tags, excludedTags, matchAnyTag and trendDays to Steam. weekly uses native rank 3 with seven days, rated uses rank 0, dependencies rank 20 and collections rank 21; the last two use a lazy Windows x64 flat-API adapter inside the existing isolated worker and reuse its Steam session. The adapter uses bounded synchronous polling to avoid competing with the SDK callback pump, and releases each query handle. No SDK initialization occurs on offline reads.
- browse language accepts all/chinese/non-chinese. The two filtered modes identify Chinese from author titles, descriptions and tags, rather than Steam's localized-return language. Each request scans at most four source pages, targets 50 matches and stops after a 15-second soft scan budget; cursor:{page,offset} continues within the original Steam ordering. Filtered replies have languageFiltered:true, totalCount:null, totalPages:null, hasMore and nextCursor; the UI reports matches on this page without claiming a global filtered total. Untagged or unidentified Chinese may appear in non-Chinese results. Subscription filtering uses the same stored heuristic locally. Changing filters resets paging; the independent subscription rail and mutation confirmation boundaries are preserved. See docs/workshop-redesign.md.
- steam-workshop.repairItem({id,expectedSteamId}) is worker-only. It rechecks the connected Steam account and HOI4 App ID around asynchronous operations, reads uncached item details, rejects foreign/banned/unavailable items, subscribes only if needed, and requests download(id,false) only when not already current or downloading/queued. Returns {id,outcome,subscription,downloadRequest,observed,errorCode,error}; submitted/accepted never means that local files are installed. See docs/steam-missing-mods.md for result fields.
- steam-worker-client: optional Electron utility process isolates SDK; exits reject pending calls, write timeouts never auto-replay. A first connect timeout retires the worker only if no connection has succeeded and no mutation has been submitted; the next explicit connect creates a fresh process. repairItem activity remains reserved after RPC timeout until an explicit worker completion/late reply or process exit. While active, getState returns the cached state with repairing:true and conflicting writes/disconnect are refused. Startup/automated tests never initialize the real SDK.
- workshop-direct (launcher downloads, docs/mod-repository.md): renderer methods route to direct:\* — getDirectState, probeDirectNetwork(options), startDirectLogin({method:"qr"|"password",accountName?,password?}), submitDirectLoginCode(code), cancelDirectLogin, logoutDirect, lookupDirectItems(text) for Workshop links/IDs/collections, downloadDirectItems(ids,{force?}), cancelDirectDownload(jobId), clearDirectJobs, checkDirectUpdates, removeDirectItems(ids), setDirectSettings({proxyMode:"system"|"direct"|"manual",proxyUrl?,concurrency?}) with concurrency 2–16 and http:// proxies only, chooseDirectLibrary, resetDirectLibrary, openDirectLibrary(id?). Only the safeStorage-encrypted refresh token persists, in <userData>/workshop-direct/account.json; passwords and codes stay in memory for one login and never reach logs or state. Steam login, depot keys and CDN chunks run in the "IRONCLAD Workshop Download" utility process (workshop-direct-worker.cjs); main owns the library index, queue and settings. Chunks are SHA-1 checked, files re-hashed, and an item is staged under <library>/.staging and swapped in by rename; replacing or removing library items is refused while the game runs. Job views carry error (legacy text) and errorDiagnostic (a catalog-checked tree or null). ensureLatest(itemId,{signal?,onProgress?}) and getLibrary() are main-only, for repository upstream fetches and for scanning <library>/394360 as another Workshop root (entries keep workshop:<id> and add origin:"library").
- mod repository (mod-project-controller): getModRepository() → {root,available,…,adoption:{total,done}|null}; chooseModRepository() → repository|null (native picker), clearModRepository(), openModRepository(); all route to projects:\* and refuse to move while projects process files. The root must be an existing writable folder, not a drive root, not inside Steam or <userData>, and never shared with the download library. adoptMods({modIds}) (≤200) copies each mod into <root>/<readable name>/ as a project, keeps going after a single failure, switches the active playset to the adopted copies in place, and returns {results:[{modId,ok,projectId?,error?…}],replaced,otherPlaysets,state}. Swap folders for repository projects live in <root>/.ironclad/<project id>/; deleted ones go to userData/ironclad-mod-trash and may be restored only to a recorded repository root or userData.
- steam-missing: createSteamMissingService({storageDirectory,getLauncherState,steam,isGameRunning?,assertOperationAllowed?}) exposes prepare({playsetId}), commit(planId), getState(), cancel(), isBusy(), dispose(). prepare derives all missing Workshop members from the selected preset, including disabled members, without writes to Steam. Its review binds the account, ordered/enabled membership and game/user directories. commit consumes the review once, rechecks context and disk availability, persists a queued job and returns immediately; the worker processes items sequentially. Confirmed per-item failures remain visible and allow later items; unknown outcomes, actor changes, unavailable operation guards or persistence failure stop later submissions. cancel stops only later items, never rolls back an accepted native call. getState returns {job,plan}. Storage is steam-missing/missing-mods.json: v2 begins with one snapshot line, appends sequenced per-item intent/results and atomically replaces the same file with a final snapshot. Dynamic records exclude names/enabled flags; limits are 8 KiB per event and 256 MiB total. Intent is synced before RPC. Partial writes cannot be hidden by terminal compaction; incomplete tails and v1 records are preserved on read. Restart never replays requests: active jobs become interrupted, an in-flight item becomes unknown, and unsent items become cancelled. Preset order/enabled state are unchanged; only a later launcher disk scan can clear a missing reference. Named renderer methods are getSteamMissingMods(), prepareSteamMissingMods({playsetId}), commitSteamMissingMods(planId), cancelSteamMissingMods(), routed to steam-missing:state/prepare/commit/cancel.
- mod-thumbnails: replaces its ID registry from state scans, deduplicates matching in-flight reads and allows at most two concurrent readers. File/ancestor identities, size and timestamps are checked around reads; links, traversal, Windows aliases and source replacements fail closed. ZIP reads are lazy/bounded, CRC-checked and never extracted; limits are 100000 entries, 20 GiB archive and 64 MiB read budget. raster-image.validatedRaster(buffer) → {mime,width,height}|null enforces 8 MiB, 8192 pixels per edge and 16 Mi pixels. PNG/GIF have bounded structural/decompression checks; JPEG/WebP still require browser decode. The frontend lazily reads visible covers, shares per-scan results, keeps a static display copy capped at 512 pixels and falls back on any failure. See docs/mod-thumbnails.md for supported variants and GIF work limits.
- publish-service: getDraft(modId), prepare(input), commit(reviewId), cancel(), getStatus(), recordStatus(job), isPublishing(). Trusted local-mod resolution produces a bounded independent snapshot; final commit rechecks exact content and identities. History persists created Workshop IDs without rewriting the local descriptor. Interrupted/unknown writes are never replayed automatically.
- With provider:"pdx", publish-service uses separate publishing-pdx storage and adds refreshStatus() for read-only recovery. Review includes the account, short description and recommended version. Only the independent descriptor snapshot receives the recommended version. Active preparation/commit/recovery reserve the game-launch gate. Provider callbacks can persist during recovery without blocking on the same queue.
- pdx-publisher: getState(), validatePublishTarget(id), startPublish(input), getPublishStatus(), refreshPublish(job), dispose(). Owns account-bound V1 upload/publish/update and final revision checks. UUID and commit intent persist before remote writes; unknown results are not replayed. Actual service visibility is returned as job.visibility, with no promised default. See docs/pdx-publication.md.
- publish-archive builds reviewed files into a ZIP with root contents and deflate level 1; exact tree, identity/hash and final ZIP checks. Compressed package must be <5 GiB; application source budget is 200 GiB/100000 files. Cleanup retains foreign modifications.
- account-service.uploadFile({path,filePath,bytes,sha256,expectedAccountId,signal,onProgress}) is main-only with fixed HOI4 upload routes. It streams a verified file, creates a fresh body after one 401 renewal, rejects changes/early responses, and closes request/response streams and file handles. No generic upload IPC is exposed.
- Steam publication: validatePublishTarget(id), startPublish({id,existingItemId,contentPath,previewPath,title,description,tags,visibility,changeNote}), getPublishStatus(). Fast asynchronous submission with worker-pushed status; ownership and account identity are checked. A new item requiring agreement pauses before upload and preserves its ID. Active uploads prevent disconnect.
- account-service.bindSession({signal?,expectedAccountId?}) returns a main-only {accountId,signal,check,dispose} lease for one login. Logout, another login (including the same user), or session expiry cancels the lease; ordinary token renewal preserves it. It is never persisted or exposed over IPC.
- pdx-content: resolve({modId,revision?,expectedAccountId?,signal?,repair?:boolean}) returns a validated canonical complete plan; protected plans include access:"repository". Every resolve fetches the repository key, raw repository.json/manifest and their detached signatures, checks the fixed official root and fresh root/repository revocation state, then parses the verified bytes. It uses pdx-manifest but still requires exactly one ordinary ZIP entry; multiple targets or unsupported compression do not obtain download capabilities. Network manifests remain bounded to 64 KiB. Signed completeSize must equal the manifest ZIP size. Each resolved complete also receives a main-only ephemeral capability used for patch selection; serializing it loses that capability. download(plan,{destination,signal,pauseSignal,onProgress,onCheckpoint,bytesPerSecond,resume?:{source,checkpoint},resolvedPlan?}) streams to an exclusive new file. Protected plans and all patch plans require their matching capability before IO. Signed resource grants/URLs never enter checkpoint, journal or IPC. Awaited checkpoints persist a verified prefix with the actual transfer plan hash (including access and patch fields) and file/ancestor identities. Pause returns {paused:true,checkpoint,bytes}; success returns {path,bytes,sha256}. Resume copies only the trusted prefix, sends exact Range/If-Range, validates 206, restarts the same transfer from zero on 200, and rehashes final disk content. Without expectedAccountId only public/unlisted metadata is eligible; account mode reads the exact revision and authorizes every signed-metadata resource and ZIP separately. Both modes validate game/ID/revision/ACL/state/region/platform. Fixed account API; public content uses the fixed CDN, protected content only validated HTTPS domains granted by that API. No CDN credentials or redirects; strict size/hash checks. Denial never triggers guessed URLs, credential forwarding or fallback to another account. See docs/pdx-protected-repository.md and docs/pdx-signatures.md.
- pdx-repository: inert createPdxRepository({account,expectedAccountId,repositoryPath,now?}) exposes urlFor({revision,filename,signal?}) for complete manifest, manifest.asc and ZIP resources; urlFor({patch:{revision,fromRevision,filename},signal?}) for the canonical declared patch folder and its manifest, manifest.asc or ZIP; or urlFor({resource,signal?}) for exactly repository.json, repository.json.asc and \_keys/public.gpg. It additionally supports the exact content-addressed file form below. Root, complete, patch and file forms are mutually exclusive. Fixed HOI4 GET routes, independent resource grants, two-entry LRU and 60-second validity margin; TTL is Unix seconds. Only main process uses this helper. Session safety across cached grants depends on the coordinator's bindSession lease and signal; resume must resolve and verify anew.
- pdx-files repair strategy: the coordinator sets main-only repair:true only for repair jobs; this strategy stays in the ephemeral capability, never an IPC/checkpoint repair flag. Repair first requests files/<bytes>\_<padded-base64url-sha256>, derived from the verified complete manifest. pdx-repository accepts urlFor({file:{bytes,sha256},signal?}); fileResource(bytes,sha256) produces the exact logical resource. prepareRepair(plan,{resolvedPlan,signal}) selects a separately verified -1 installation patch only when the signed repository advertises -1 and the actual files content response is 404. A 200 keeps files-only transfer; a later failure stops. Repositories without -1 retain files→same-revision complete compatibility on actual content 404, with an independent grant. Grant denial, cancellation, redirects, authorization, network, length and hash failures do not trigger fallback or anonymous retry. A selected patch failure never silently retries complete. Existing Range, ETag, final hash and disk rehash guards remain. Manifest hashes accept canonical padded standard or URL-safe Base64, rejecting mixed alphabets and invalid trailing bits. See docs/cpatch-download-paths.md.
- pdx-integrity: getManifest({revision,fromRevision?,loadResource,lookupRevocation}) reads bounded raw byte snapshots, verifies both detached signatures before decoding/parsing, and requires repository format 0.3 plus the exact revision and numeric completeSize. Patch mode loads the exact fromRevision_to_revision manifest and validates declared packed/unpacked sizes, including a zero unpacked total for empty operations; packed ZIP size remains positive. It does not reuse the complete manifest signature as a patch signature. pdx-signature pins the production root fingerprint AF28077C9C565B53F3CD5A65788AA56D99D64E1C and root certification of the repository key. The narrow legacy key-expiry exception retains date, certification, signing-capability, binding/back-signature and revocation checks; SHA-1 is allowed only for legacy key certifications, while binary content signatures require SHA-256/384/512. Fresh revocation queries use the fixed production endpoint without credentials or redirects; 204 and the official legacy 404 mean no certificate, network/other failures stop, and a 200 certificate must contain exactly one target-primary-key self-signed revocation packet. Valid, forged or malformed revocation responses all stop the download. See docs/pdx-signatures.md.
- pdx patch selection: getPatchSize(plan,{resolvedPlan,fromRevision}) and resolvePatch(plan,{resolvedPlan,fromRevision,signal}) require the matching trusted complete capability. resolvePatch independently verifies repository/patch signed resources and fresh revocations, binds completeSize to the target, and checks patch packed/unpacked sizes against signed advertisement and manifest. Its canonical plan adds kind:"patch", fromRevision and unpackedBytes; the target binding remains ephemeral. A normal update selects a patch only when smaller than complete, the old complete is re-resolved/verified against the managed installation archive digest, and a fully verified original-ZIP cache lease is available. Before selection, unavailable cache/old-source optimization uses target complete; task/account cancellation and signed-metadata integrity errors still stop. After selection, any permission, signature, network, container, source or target failure stops without changing transfer type. A pinned patch resume must match both patch and old source again or retain fragments and fail.
- pdx-manifest: parsePdxManifest(input,{expectedName?,maxBytes=16MiB,maxEntries=100000,maxFileBytes=5GiB,maxTotalBytes=20GiB}={}) copies Buffer/string bytes, requires strict UTF-8, exact unique Name/Hash headers and sha256, and returns frozen {name,hashAlgorithm,entries}. Entries retain input order and flags; each has {path,type,bytes,sha256,flags}, with optional {unpackedBytes,compression} only when c is set. Types are file/directory/symlink; directories require bytes:0 and sha256:"", symlinks require bytes:0 and a valid digest, and empty ordinary files are allowed. CSV has exactly four or six fields, one physical line per record; only drwxcs flags are allowed, with d+s and d+c rejected. Canonical padded standard or URL-safe Base64 SHA-256 converts to lowercase hex; unknown compression remains inert data. Limits cover total input, 64 KiB lines, entry count, per-entry packed/unpacked and separate aggregate packed/unpacked totals. Invalid input yields fixed INVALID_MANIFEST or RESPONSE_TOO_LARGE errors. This parser does not verify signatures, revisions, actual files or authorization. See docs/pdx-patch-planning.md.
- pdx-patch-path: normalizePdxPatchPath(value,{directory=false}={}) converts backslashes and permits removal of one directory trailing slash, rejecting traversal, absolute paths, unsafe Windows names, isolated surrogates, replacement/control characters, trailing dots/spaces, device stems including spaced extensions, and path/segment/depth excess (1024 UTF-8 bytes / 255 bytes / 64). pdxPatchPathKey uses NFC→Unicode uppercase→NFC for conservative collision checks. Manifest and plan reject aliases and file/symlink ancestors, including implicit parent spellings. Normalization does not grant filesystem access; failures use INVALID_MANIFEST.
- pdx-patch-plan: parsePdxPatchOperations(Buffer|string) parses bounded UTF-8 rows using the exact colon-space delimiter into frozen operations, recognizing c/d/k/n/p/s; empty operations are valid. createPdxPatchPlan({operations,targets,sources=[],payloads=[]}) takes raw operations and typed manifest identities, returning frozen {deletes,directories,actions,operationCount}. Deletes are grouped with directoryPolicy:"empty-only"; directories include implicit parents in depth order; each non-directory target has at most one explicit producer or an implicit k requiring identical source type/bytes/sha256. Source-only surplus paths are not copied. n binds same-name payload length, p binds .vcdiff and a regular old file or empty source, s records a 1–4096-byte raw target payload without creating a link. Duplicate producers/deletes, aliases, invalid types, missing/unused payloads or source mismatches fail. Limits are 8 MiB operations, each row <64 KiB, 100000 rows/array entries/namespace nodes (implicit parents included), 5 GiB per file/payload and separate 20 GiB source/target/payload totals. Errors are INVALID_INPUT, PATCH_INVALID, PATCH_UNSUPPORTED, PATCH_RESOURCE_LIMIT, SOURCE_CHANGED or HASH_MISMATCH. It performs no IO, signature verification, payload hashing or filesystem scheduling/commit; recognizing six types does not enable general filesystem execution. See docs/pdx-patch-planning.md.
- pdx-patch-archive: applyPdxPatchArchive accepts private bounded patch/source/scratch/target byte callbacks and the trusted expectedTargetFilename/Bytes/Sha256. It validates the patch ZIP, entry paths/counts, sizes, compression ratio, CRC and bounded UTF-8 operations naming only that target ZIP, then uses the shared planner. The executable subset is at most one d plus one n/p/k; empty operations or d alone require a verified identical source and produce implicit k. n reads the target ZIP payload; p reads target.zip.vcdiff with a trusted old source or the empty-source SHA-256; k copies a verified source. d is logical against a fresh empty target handle and never deletes the old installation/cache. c/s, multiple producers/targets and extra payloads are rejected. Patch/source/target bounds are 5 GiB, operations 64 KiB, expanded total 5 GiB + 64 KiB, with at most eight preliminary ZIP entries and only one/two accepted entries; source and unpacked total may be zero. VCDIFF/XZ retain their own hard budgets. Final target is fully re-read and must equal the complete plan. It has no filesystem, network, authorization, commit or cleanup authority.
- pdx-patch-workspace: createPdxPatchWorkspace({directory,signal?}) accepts the coordinator's existing exclusive staging directory and returns frozen {openPatch,createScratch,createTarget,proofs,close}. Fixed files are patch.zip (fully hashed read-only), patch-data.bin and content.zip (wx+ sequential append). Files/ancestors, realpaths, size, timestamps and single hardlink are guarded around bounded IO; reads return exact Buffers up to 8 MiB and writes accept up to 64 MiB windows with 64 KiB internal blocks. Caller input is copied before yielding; failed writers cannot be reused. Target finish fsyncs and re-reads the full expected hash, returning numeric {ino,dev,birthtimeMs,size,mtimeMs,ctimeMs}. proofs() waits previous operations, blocks later IO/creation, hashes each current prefix against intended bytes and rechecks all identities, returning frozen [{name,bytes,sha256,identity}]. Cancellation is never ignored to manufacture cleanup proof. close is idempotent, releases handles even after cancellation, and can retry failed closes. This module never creates directories or deletes files.
- pdx-subscriptions: getState({refresh?}), subscribe({modId,revision?}), unsubscribe(modId). Returns {accountId,items:[{modId,title,revision?}],error?}; revision is an explicit pin, not latestVersion. Requests bind to expectedAccountId; ordered mutations deduplicate concurrent identical submissions. Structured errors distinguish writeSucceeded and outcomeUnknown; no automatic mutation replay. See docs/pdx-subscriptions.md for default-set and pagination evidence.
- pdx-file-integrity: create/verify/compare use a trusted extracted ZIP after descriptor sanitization, binding modId, revision and archiveSha256 to relative paths, sizes and SHA-256. Indexes remain under the fixed installer control root at indexes/<uuid>.json; each installation references {version:1,id,sha256,bytes}. Verification checks the index digest and binding before scanning installed files, returns intact/damaged/unverified plus missing/changed/extra/unsafe counts, and never follows links. Limits are 100000 entries, 20 GiB expected total, 4 GiB per file, 64 MiB per index and 100 returned issues. This is locally stored state derived from a verified ZIP, not an official signed per-file manifest. Failed/cancelled creation can retain an unreferenced index; no index garbage collection is implemented. See docs/pdx-repair.md.
- pdx-install: install({archivePath,plan,userDataPath,signal,onProgress,repair?:{installationId}}), verify(modId,{userDataPath,installationId,signal,onProgress}), list({includeDamaged?:boolean}), recover(), uninstall(modId,{userDataPath}). SHA-256 and ZIP CRC/size/path validation; links, traversal, Windows aliases and case collisions rejected. Records expose archiveSha256 and installationId. Default list requires matching content-root identity and registration, without scanning every file; includeDamaged:true also exposes recorded installations with changed/missing content root or registration as installationDamaged:true. verify performs file and registration checks against the exact managed installation. Repair pins the same revision and archive digest, preserves old content and a snapshot of an existing ordinary registration, and supports changed/missing registration with rollback/restart recovery. Unsafe or hard-linked foreign registrations fail closed. A healthy legacy install gains a trusted ZIP-derived index without replacing its files, registration or installationId. Transactional replacement changes installationId and preserves presets. See docs/pdx-repair.md.
- pdx-install relocation: planRelocation({userDataPath,targetParent:null|string}), relocate({planId,signal,onProgress}), getStorageState({userDataPath}), cancelRelocationPlan(planId). v2 database keeps control files and file-integrity indexes fixed while trusted content roots and per-userdir location selections change. v1 active records upgrade; unregistered legacy directories remain in place. Plans include current and verified retained version entries, byte/file totals, conflicts and retained paths. Copies are verified before transactional registration and database commit; matching old files are released, changed content retained. Recovery shares the original installer queue/disk lock.
- pdx-relocation coordinates reviewed plans and responsive progress with prepare/commit/cancel/discard/getState/recover/assertReady/isBusy/isBlocked/dispose. It binds the current game userdir and reserves mutations synchronously. Uncertain recovery remains blocked until explicit recovery succeeds; read-only replies cannot clear that gate. Startup and failed-cleanup retained paths remain visible. The actual installer journal, rather than a replayable UI job, determines restart recovery.
- pdx-downloads: getState(), start({modId,revision?,authorization?:"anonymous"|"account"}), repair({modId,authorization?:"anonymous"|"account"}), pause(), resume(), cancel(), setLimit(bytesPerSecond), uninstall(modId), isBusy(). getState returns {job,installations,bytesPerSecond}; job includes canPause/canResume/canCancel and may be verifying/pausing/paused. Repair derives the current user-directory installation, revision and installationId in main, rejecting renderer-supplied paths, revision or installation identity. A healthy anonymous repair check performs no network IO; account mode first validates the login session, but a healthy check requests no content metadata, signed resources or ZIP. The local verifying phase permits cancel but not pause. Missing/unusable legacy indexes require a newly verified same-revision ZIP; damaged installs use the original transaction and retain old content. Anonymous is the default. Account mode obtains the current account lease in the main process and binds metadata, CDN transfer and installation to its signal; the renderer cannot supply an account ID or token. Only the chosen mode persists, never a reusable authorization. resume accepts no arguments and rebinds the current session, user directory and exact pinned plan; repair also rechecks its installationId. Reopening never contacts the content provider automatically. Paused/held fragments block new tasks until explicit resume or cancel; installation cannot pause, and its transaction determines the commit outcome. The v2 journal stores {job,bytesPerSecond,staging,partial,resumeSource}; repair jobs also retain operation and installationId, while v1 unverified fragments are preserved without resuming. A replacement checkpoint is saved before old-source cleanup; every intermediate journal is independently loadable. Progress reads remain responsive during installation. 0 means unlimited; maximum 1 GiB/s. Staging cleanup requires recorded identities and prefix hash; unknown tails and external modifications are retained in retainedDownloadDirectories (legacy first path: retainedDownloadDirectory). See docs/pdx-resume.md and docs/pdx-repair.md.

## Desktop boundary

Main injects an inert `createPdxArchiveCache({storageDirectory:<userData>/pdx/archives})` into downloads. After a verified complete transfer or reconstructed target and before installation, downloads optionally `put(plan,{sourcePath,signal})` with combined account/task/pause cancellation. Cache budget/storage errors skip saving; cancellation, pause and account changes still stop installation. Patch source selection opens only a fully verified original-ZIP lease after independently re-resolving the old complete. No installed-directory recompression or official cache reuse occurs. Installation revalidates its own target ZIP and transaction. No cache path, lookup or codec capability crosses IPC; exact interfaces and hard limits are documented in [pdx-delta-core](docs/pdx-delta-core.md).

The v2 download journal separates target partial.plan, optional actual patch partial.transferPlan and optional old complete partial.sourcePlan. Checkpoint planKey always binds transferPlan || plan, including kind/fromRevision/unpackedBytes; unpackedBytes:0 is preserved as a meaningful signed value for empty-operation ZIPs, never a zero-length target or transfer. Patch downloads use patch.zip and decoded targets use content.zip. A -1 installation patch has no sourcePlan. Resume re-resolves target, patch and required old source, rechecks signatures/access/cache identities and copies only the matching prefix. A changed selected patch or missing old cache retains fragments instead of switching to complete. After target finish, workspace proofs for scratch/target are persisted as staging.artifacts; cleanup independently rehashes and rechecks recorded identities, while the transfer file retains its original checkpoint/identity proof. Unknown files, tails, crash/cancel products without proof and external changes are retained. Only the fully verified target complete plan enters the original installer transaction; old content, registration backups and preset state remain protected by that transaction.

preload exposes named methods, never generic invoke/filesystem/network/SQL/provider calls. repairPdxMod(input) invokes only pdx:repair with modId and authorization. Main validates sender and main frame. Native dialogs wrap JSON exchange/diagnostics; external links use allowlisted destinations or numeric mod IDs. Sandbox/context isolation/web security remain enabled; navigation/popups/permissions denied. Diagnostics omit tokens and raw IPC input. Game launch and active publication/download/validation/installation exclude each other. Account providers can bind a request to expectedAccountId before any authenticated network call; account changes invalidate outstanding request epochs.

Explicit localized errors keep the legacy message and may carry a bounded diagnostic tree: message {key,values}, sequence {parts}, or literal {text}, each tagged by kind. Only own keys from the bundled English catalog are accepted; string/finite-number values are literal. Limits are depth 8, 128 nodes, 8192 total input characters and 64 items per array. Invalid/oversized metadata falls back to the legacy message. Main normalizes metadata and returns a private \_\_ironcladDiagnosticError:1 envelope with message, diagnostic and optional uppercase code; preload unwraps it into a rejected Error, preserving named-method rejection semantics despite Electron stripping custom Error fields. No generic channel is exposed. News/catalog/relocation/publication state uses optional errorDiagnostic beside error; original schemas and strings remain compatible. The renderer translates only explicitly marked nodes and preserves user/remote literals; it does not recursively infer arbitrary text. See docs/launcher-i18n.md. Launcher-download errors use the same tree end to end: HttpError builds its message from a catalog key, a failed CDN host is wrapped as "<manifest|chunk> download failed: {0}" with the inner tree as the value, the worker and client pass the tree through unchanged, and workshop-direct re-checks it against the catalogs before storing it as errorDiagnostic or attaching it to a rethrown wait error.

diagnostics:export defaults to IRONCLAD-diagnostics.zip, with a JSON filter retained. A selected .json extension (case-insensitive) keeps the JSON report; other filenames receive a ZIP containing diagnostics.json, events.jsonl and generated logs/history-NNN.jsonl entries. After save approval, one diagnostics-log snapshot is added as logHistory; both formats serialize that explicit data. The archive helper reads no paths, official logs, account stores or player files. The live ring retains 200 events. Account event messages are omitted; other summaries redact common credential patterns, with no claim of universal free-text detection. Cancellation writes nothing; export write failures reach the caller. Paths and warning text retain their original language.

diagnostics-log exposes createDiagnosticsLog({storageDirectory,maxFileBytes?,maxFiles?,maxPending?,deadlineMs?,fileOps?,now?}) and sanitizeDiagnosticEvent(raw). Construction performs no IO. record(event) synchronously returns queue acceptance; it never waits for persistence. flush()/close() return status; snapshot() returns {schemaVersion:1,directory,limits,status,files:[{name,sessionId,part,createdAt,events,truncated}]}. Defaults are hard upper limits: 2 MiB per file, 3 files, 64 unfinished events and 2000 ms per wait. Queue overflow increments droppedEvents. A complete write is synced; flushed complete records survive restart, while unsynced/queued records may be lost. New instances create new UUID sessions, retaining only verified managed logs; complete corruption or unsafe identities disable persistence and preserve evidence. Truncated final lines are skipped and remain eligible for ordinary retention. Reads and enumeration are bounded. IO failure/timeout never fails an ordinary business IPC. Normal will-quit is prevented once, then reissued after the bounded close settles. Full behavior and verification are in docs/diagnostics.md.

Steam missing-mod submissions reserve the same game-launch/file-operation gate as other active mutations; an RPC timeout does not release a native call still in progress. The renderer cannot choose repair item IDs or an account directly: it receives a main-process review and submits only its planId. Reading persisted results does not initialize Steam or replay mutations.

The official speed-limit menu applies to CPatch only. Steam speed and pause remain controlled by the Steam client; no per-item Steam throttling/pause API is promised. IRONCLAD's own authorized PDX complete/patch limits and resume state are independent of CPatch. The product is a local portable launcher without self-update. Official complete-package signature trust was implemented in 0.15, followed by installed-file validation/repair in 0.16, files with complete fallback in 0.17, and original-ZIP retention plus an independent bounded VCDIFF/XZ core in 0.18. Version 0.19 integrated signed patch selection, source caching, advertised -1 installation patches after files 404, and single-ZIP n/p/k reconstruction with the original transaction. Its historical acceptance reconstructed actual large official p-delta targets and an actual no-source n installation patch, matching independently signed complete hashes and workspace proofs; see docs/official-patch-acceptance.md and docs/official-install-acceptance.md. These remain 0.19 evidence, not new 0.20 runs. Version 0.20 adds general manifest/path/operation planning and only the bounded single-ZIP execution additions described above: empty-operation implicit copy, d+n/p/k and no-source p. Production-module integration fixtures exercise signed zero-unpacked pause at 64 bytes, offline reopen and exact Range continuation/installation, d+n preserving the old install, and files-404 no-source-p repair; accounts, network and content are isolated fixtures. General c/s and arbitrary multi-target filesystem execution/transactions, actual k/CDN/account samples, other repository/codec variants and official cache/checkpoint compatibility remain unfinished or unproven. Current hidden Electron isolation checks pass; portable/game/account/Steam SDK/publication acceptance remains pending, and the Roadmap goal remains active. Current full-suite/UI/package evidence belongs in ROADMAP.md; docs/pdx-patch-planning.md, docs/pdx-repair.md and docs/cpatch-download-paths.md describe behavior, while docs/cpatch-signature-research.md retains historical protocol evidence.

Tests use temporary fixtures and fake network/processes. Current counts, headless UI results and package evidence are listed in ROADMAP.md and test-results/0.25.1/verification-summary.json. Node 1356/1356, cover UI across both playset columns, Workshop UI 41, hidden Electron, build and formatting checks pass. A read-only audit of 391 real local registrations increased readable artwork from 181 to 369; all 369 decoded in Edge, with no regressions or settings writes. The desktop fixture additionally verifies fallback thumbnail IPC and decoding through the sandboxed production preload. Prior menu/general/playset UI evidence remains in test-results/0.25.0/verification-summary.json. Headless Edge and hidden Electron never operate the foreground or initialize real services. Historical 0.8.0 and 0.7.0 evidence remains separate; current offscreen execution does not establish real-game or portable execution.
