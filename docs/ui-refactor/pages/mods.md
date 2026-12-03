# 模组管理（`page === "mods"`）

参考：`reference/png/Mods.png`（默认）、`Mods--cards.png`、`Mods--io-menu.png`、`Mods--set-menu.png`、`Mods--coverage.png`、`Mods--snapshot.png`、`Mods--filtered-empty.png`；第二轮加的依赖视图、撤销和变化浮层见 `ModsSafety*.png` 与 `features/mods-safety.md`。

现有实现：`src/PlaysetWorkspace.jsx`（双栏）、`src/ModContextMenu.jsx`（右键菜单）、`src/PlaysetSnapshots.jsx`、`src/ModCoverage.jsx`、`ParityPanels.jsx` 的 `PlaysetTransfer`（导入导出）、`src/LocalModEditor.jsx`。逻辑模块 `member-order.mjs`、`bulk-add.mjs`、`source-filter.mjs`、`playset-name.mjs`、`playset-delete.mjs` 保留，按下文调整。

## 1. 变化概要

- 行高从 88px 改为 44px 紧凑行，默认紧凑，模组库右上角可切到卡片。正常的行不写状态字，只标“版本不匹配”“文件缺失”等问题。
- 页面右上角三个按钮：“导入 / 导出”（合并成一个菜单）、“组合快照”、“覆盖检查”（后两者改成右侧工具抽屉）。
- 播放集只在侧栏启动区切换；这里的播放集标题旁只留“播放集操作”菜单（新建、复制、重命名、删除）。
- 来源筛选只剩“全部 / Steam 工坊 / 本地”（去掉 Paradox，合同 16.1 节；旧的 Paradox 模组只出现在“全部”里，见合同 16.3 节）。
- “创建本地模组”挪到本地项目页（`pages/other-pages.md`）。

## 2. 布局

主内容区不整体滚动：`main` 改为纵向 flex、`overflow:hidden`、内边距 24px 28px 20px、间距 16。

1. **标题行**：H1“模组管理”（`margin-right:auto`），右侧三个次要按钮，间距 8，允许换行：
   - “导入 / 导出”：`ArrowUpDown` 14px + 文字 + `ChevronDown` 12px，点击展开下拉菜单（右对齐，距按钮 6px）：“导入官方播放集”“从 JSON 导入”，分隔线，“导出当前播放集（JSON）”。三项分别调用现有的 `getOfficialPlaysets/importOfficialPlaysets`、`importPlaysetFile`（或粘贴文本 `importPlayset`）、`exportPlaysetFile`；“导入官方播放集”沿用现有的选择对话框。
   - “组合快照”：`Archive` 风格图标（用 `Package` 即可）+ 文字，打开组合快照工具抽屉。
   - “覆盖检查”：`ScanSearch` 风格图标（用 `Search` 即可）+ 文字，打开覆盖检查工具抽屉。
2. **双栏网格**：`flex:1; min-height:0; display:grid; grid-template-columns:repeat(auto-fit, minmax(340px, 1fr)); grid-auto-rows:minmax(320px, 1fr); gap:16px; overflow-y:auto`。窄到放不下两栏时上下排列，由网格整体滚动。
   - 左栏：模组库面板。
   - 右栏：当前播放集面板。
3. 每个面板：卡片外观、`overflow:hidden`、纵向 flex；头部内边距 14px 14px 10px、间距 10、下边框 `--divider`；列表区 `flex:1; overflow-y:auto`。

### 2.1 模组库面板

头部：

| 行 | 内容 |
| --- | --- |
| 1 | H2“模组库” + 计数胶囊（`pill-dim`，数字）；右侧分段切换 `role="group" aria-label="显示密度"`：两个 `icon-btn`“紧凑列表”（`List`）/“卡片列表”（`LayoutList`），带 `aria-pressed` |
| 2 | 搜索框（高 34，占满宽）`aria-label="搜索模组库"`，占位符“搜索名称或标签” |
| 3 | 分段切换 `aria-label="模组来源"`：全部 / Steam 工坊 / 本地；下拉框 `aria-label="模组状态"`：所有状态 / 已在播放集 / 未加入 / 有问题；下拉框 `aria-label="排序"`：名称 A → Z / 最近更新。控件高 34 |
| 4 | 左：“显示 {0} / {1} 项”（12px `--muted`）；有类别筛选时后面接一个可移除的筛选标签“类别：{类别名}”（`tag-neutral` + 12px `X`，`aria-label="清除类别筛选"`）；右：`btn-link`“+ 加入筛选结果（{0}）”（数量为筛选结果里未加入的项；为 0 时禁用） |

类别筛选没有单独的控件，只由命令面板的“只看汉化模组”这类操作设置（`features/command-palette.md` 3.1 节），类别规则见合同 6.3 节；“清除筛选”也会清掉它。

列表（`ul aria-label="模组库列表"`），紧凑行（`components.md` 第 4 节）：

- 类别图标块 → 名称（单行省略）→ 问题标签 → 右侧元数据“{来源} · {支持版本}”（来源：Steam / 本地；未声明版本写“未声明版本”）→ 操作。
- 已在播放集里的项：右侧显示 16px 绿色 `Check`（无按钮）。未加入的项：32×32 描边“加入”按钮，`aria-label="加入播放集：{名称}"`。
- 右键菜单沿用 `ModContextMenu`（显示改名、汉化并记住、恢复原名、复制 ID、目录／来源页、更新、移出当前播放集、删除），样式换成通用菜单。

卡片视图（`Mods--cards.png`）：行高 68，图标块换成 44×44 的封面（现有 `ModThumbnail`，读不到封面时退回类别图标），名称 14px/600，第二行“{来源} · {版本} · {标签}”。播放集面板跟随同一个密度设置。密度选择存在会话级视图记忆（现有 `useRememberedView`），不写入设置文件。

空状态：

| 情况 | 显示 |
| --- | --- |
| 筛选无结果 | 列表区：“没有符合筛选条件的模组。”+ 次要按钮“清除筛选”（重置搜索、来源、状态） |
| 库为空 | 沿用现有 `library-empty.mjs` 的判断和文案，按钮改为“发现模组 →” |

### 2.2 当前播放集面板

头部：

| 行 | 内容 |
| --- | --- |
| 1 | H2 播放集名（单行省略）+ 12px `--muted`“{0} / {1} 已启用”；有依赖问题时接一个可点击的胶囊（`pill-warn`，“{0} 个问题”，算法见合同 6.4 节），点了进入依赖视图（`features/mods-safety.md` 第 4 节）；最右 `icon-btn`（`MoreHorizontal`，`aria-label="播放集操作"`）展开菜单：新建播放集 / 复制 / 重命名 / 分隔线 / 删除播放集（危险色） |
| 2 | 搜索框 `aria-label="搜索当前播放集"`，占位符“搜索当前播放集” |
| 3 | 左：“加载顺序：拖动把手，或用 ↑ ↓ 调整”（12px `--muted`）；右：`btn-link` 风格的“全部停用（{0}）”（数量为已启用数，0 时禁用；文字色 `--text-secondary`，不用金色） |

列表（`ol aria-label="当前播放集模组"`），每行：拖动把手 → 两位序号 → 类别图标块 → 名称 + 问题标签 → 上移 / 下移（首行禁用上移、末行禁用下移，禁用色 `--text-disabled`）→ 启用开关 → 移除。`aria-label` 分别为“上移 {名称}”“下移 {名称}”“启用 {名称}”“从播放集移除 {名称}”。

拖动排序、键盘排序、乐观更新队列沿用 `member-order.mjs`。停用的成员保留位置，名称变灰。

播放集操作菜单的四项沿用现有逻辑：新建、复制用 `uniquePlaysetName`；重命名用行内输入；删除走 `playset-delete.mjs` 的判断（最后一个播放集不能删等规则不变）。第一轮的删除确认框在想法 4 上线后改为执行后给撤销提示“已删除播放集“{名称}””，撤销会原样恢复这个播放集并切回它（`features/mods-safety.md` 第 2 节）。

## 3. 工具抽屉

### 3.1 覆盖检查（`Mods--coverage.png`）

工具抽屉（宽 440，非模态）。头部：H2“覆盖检查”，副标题“{播放集名} · {0} 个已启用模组”，关闭按钮 `aria-label="关闭覆盖检查"`。

正文：

- 三个统计格（三列）：大号数字 + 说明，分别是“同路径文件”“replace_path”“重复事件 / 国策 ID”。
- 一行说明（12px `--muted`）：“覆盖提示不能证明必然不兼容，请结合作者说明判断。”
- 结果列表：每条一行等宽小字路径（如 `common/national_focus/germany.txt`），下一行“{先加载} ← {后加载}（后加载，生效）”。
- 底部：次要按钮“复制结果”“重新检查”。

数据与进度沿用 `scanModCoverage` / `getModCoverageProgress` / `cancelModCoverage` / `readModCoverageEvidence`，扫描中显示现有的 `CoverageProgress`（换成进度条组件）。

### 3.2 组合快照（`Mods--snapshot.png`）

工具抽屉。头部：H2“组合快照”，副标题为播放集名，关闭按钮 `aria-label="关闭组合快照"`。

正文：一句说明“保存当前启用模组的实际文件，之后可以恢复成独立的本地项目和播放集。”；快照列表每项：名称（14px/600）+“{日期时间} · {0} 个模组 · {大小}”+ 次要按钮“恢复为播放集”；底部 `btn-gold-outline`“新建快照”。

数据沿用 `getPlaysetSnapshots` / `createPlaysetSnapshot` / `restorePlaysetSnapshot` / `verifyPlaysetSnapshot` / `discardPlaysetSnapshot` / `openPlaysetSnapshotFolder` 及进度接口。验证、丢弃、打开目录放在每项的“更多”菜单里。

## 4. 第二轮要加的东西

这些在 `features/mods-safety.md` 里规定，这里只列落点：

| 想法 | 落点 |
| --- | --- |
| 4 撤销代替确认 | 移除成员、全部停用、批量加入、应用建议顺序、还原播放集、删除播放集：执行后右下角撤销提示，不再弹确认（单个开关和上移下移本身就能点回去，不给提示） |
| 5 启动前看变化 | 侧栏启动区状态行 + 变化浮层 |
| 9 依赖感知 | 行内标签；播放集头部的问题胶囊 → 依赖视图（右栏 320px 的“依赖与顺序”面板）；建议顺序审阅抽屉 |

## 5. 验收

- 1320×900 与 `Mods.png` 一致：两栏、44px 行、头部控件位置；1000×740 时两栏仍并排（最小列宽 340）。
- 卡片视图、导入导出菜单、播放集操作菜单、两个抽屉、筛选无结果，分别与对应参考图一致。
- 来源分段切换只有三项；`source-filter.mjs` 不再接受 `pdx`（合同 16.1 节）。
- 键盘：Tab 能到达每行的上移、下移、开关、移除；上移/下移后焦点留在同一个模组上（`focus-keep.mjs`）。
- `npm run test:playsets-ui`、`test:mod-menu-ui`、`test:snapshots-ui`、`test:coverage-ui`、`test:mod-library-empty-ui`、`test:playset-*-ui` 按新结构更新并通过。
