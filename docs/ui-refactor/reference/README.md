# 原型静态参考

这里是 2026-11-29 定稿的布局原型（Design 画布，私有链接，其他工具打不开）导出的静态版本。实现界面时以这里为准，不需要访问画布。

## 目录

| 路径 | 内容 |
| --- | --- |
| `png/` | 每个状态一张截图，尺寸就是设计尺寸（主窗口 1320×900）。多模态工具可以直接看图。 |
| `html/` | 同一状态的静态网页，没有脚本，任意浏览器打开即可。所有尺寸、颜色、文案都以行内样式写在元素上，用开发者工具可以量到精确数值。 |
| `source/` | 原型源文件（`.dc.html`）和画布布局 `canvas.json`。每个文件末尾的 `class Component` 是原型的交互逻辑（拼音匹配、二分排查、顺序建议等），实现时可对照，但不要照搬示例数据。 |
| `render.mjs` | 从 `source/` 重新生成 `html/` 和 `png/` 的脚本。 |

重新生成（在仓库根目录执行；PNG 需要本机已装的 Edge 或 Chrome，不会下载浏览器）：

```bash
node docs/ui-refactor/reference/render.mjs
```

```bash
TEST_BROWSER_CHANNEL=chrome node docs/ui-refactor/reference/render.mjs --png
```

## 怎么用这些参考

1. **视觉以 `html/` 为准**：间距、字号、颜色、圆角、边框，量 `html/` 里的元素。PNG 是在 macOS 上用 Chrome 截的，字体会和 Windows 上略有差别（Windows 用 Segoe UI / 微软雅黑）。
2. **文案以 `html/` 为准**：中文文案就是 i18n 键（见 `docs/launcher-i18n.md`），照抄原文，不要改写。两种例外：示例数据（模组名、存档名、时长、日期）要换成真实数据；规范里明确改过的文案以规范为准（例如“依赖”改为“加载顺序参考”，汇总见合同第 9 节和 `docs/roadmap-3.md` 的“与原型不同的地方”）。
3. **行为以规范文档为准**：原型只演示了主要路径。空状态、错误、加载中、权限不足等情况写在 `docs/ui-refactor/` 的页面和功能规范里；规范和原型冲突时以规范为准。
4. **数据以 `docs/roadmap-3-contract.md` 为准**：原型里的数字（例如“约 2.3 GB”“5 处变化”）都是示意，真实值来自合同里定义的接口。
5. `BottomBar` 是未采用的方案，只作对照，不要实现。
6. 原型的徽标“布局原型 · 示例数据”不要实现；真实程序沿用现在的预览徽标规则（只在界面预览里显示“界面预览 · 示例数据”）。

## 画板与状态

共 55 个状态。“状态”一列就是文件名里 `--` 后面的部分，默认状态没有后缀。

### Main · 总览 (1320×900)

| 状态 | 说明 | 文件 |
| --- | --- | --- |
| 默认 | 总览，默认 | [html](html/Main.html) · [png](png/Main.png) |
| mode-menu | 总览，启动模式菜单展开 | [html](html/Main--mode-menu.html) · [png](png/Main--mode-menu.png) |

### Mods · 模组管理 (1320×900)

| 状态 | 说明 | 文件 |
| --- | --- | --- |
| 默认 | 模组管理，紧凑行（默认） | [html](html/Mods.html) · [png](png/Mods.png) |
| cards | 模组管理，卡片视图 | [html](html/Mods--cards.html) · [png](png/Mods--cards.png) |
| io-menu | 导入/导出合并菜单 | [html](html/Mods--io-menu.html) · [png](png/Mods--io-menu.png) |
| set-menu | 播放集管理菜单 | [html](html/Mods--set-menu.html) · [png](png/Mods--set-menu.png) |
| coverage | 覆盖检查抽屉 | [html](html/Mods--coverage.html) · [png](png/Mods--coverage.png) |
| snapshot | 组合快照抽屉 | [html](html/Mods--snapshot.html) · [png](png/Mods--snapshot.png) |
| filtered-empty | 筛选无结果 | [html](html/Mods--filtered-empty.html) · [png](png/Mods--filtered-empty.png) |
| disable-all | 全部停用后（第一轮画板直接执行；第二轮规定为执行后给撤销提示，见 ModsSafety） | [html](html/Mods--disable-all.html) · [png](png/Mods--disable-all.png) |

### Settings · 设置 (1320×900)

| 状态 | 说明 | 文件 |
| --- | --- | --- |
| 默认 | 设置 · 常规 | [html](html/Settings.html) · [png](png/Settings.png) |
| game | 设置 · 游戏 | [html](html/Settings--game.html) · [png](png/Settings--game.png) |
| steam | 设置 · Steam | [html](html/Settings--steam.html) · [png](png/Settings--steam.png) |
| storage | 设置 · 存储 | [html](html/Settings--storage.html) · [png](png/Settings--storage.png) |
| maintenance | 设置 · 维护 | [html](html/Settings--maintenance.html) · [png](png/Settings--maintenance.png) |

### Discover · 发现模组 (1320×900)

| 状态 | 说明 | 文件 |
| --- | --- | --- |
| 默认 | 发现模组（只剩 Steam 创意工坊） | [html](html/Discover.html) · [png](png/Discover.png) |
| subscribed | 点击“订阅”后的卡片状态 | [html](html/Discover--subscribed.html) · [png](png/Discover--subscribed.png) |

### Unchanged · 本轮不改的页面 (1320×900)

| 状态 | 说明 | 文件 |
| --- | --- | --- |
| 默认 | 本轮只换外观的页面 | [html](html/Unchanged.html) · [png](png/Unchanged.png) |

### LaunchStates · 启动区的四种状态 (1200×480)

| 状态 | 说明 | 文件 |
| --- | --- | --- |
| 默认 | 启动区四种状态 | [html](html/LaunchStates.html) · [png](png/LaunchStates.png) |

### BottomBar · 未采用：启动区放在窗口底部 (1320×900)

| 状态 | 说明 | 文件 |
| --- | --- | --- |
| 默认 | 未采用：启动区放窗口底部（只作对照，不要实现） | [html](html/BottomBar.html) · [png](png/BottomBar.png) |

### Campaigns · 战役档案：按当时的配置继续 (1320×900)

| 状态 | 说明 | 文件 |
| --- | --- | --- |
| 默认 | 战役档案：有更新的战役 | [html](html/Campaigns.html) · [png](png/Campaigns.png) |
| same | 配置一致的战役 | [html](html/Campaigns--same.html) · [png](png/Campaigns--same.png) |
| missing | 缺模组，不能继续 | [html](html/Campaigns--missing.html) · [png](png/Campaigns--missing.png) |
| frozen | 已冻结 | [html](html/Campaigns--frozen.html) · [png](png/Campaigns--frozen.png) |
| bound | 绑定一个自动发现的存档 | [html](html/Campaigns--bound.html) · [png](png/Campaigns--bound.png) |
| dismissed | 全部忽略后 | [html](html/Campaigns--dismissed.html) · [png](png/Campaigns--dismissed.png) |

### ModsSafety · 模组管理：撤销、依赖、启动前变化 (1320×900)

| 状态 | 说明 | 文件 |
| --- | --- | --- |
| 默认 | 默认：依赖与顺序面板、启动前变化浮层（左下）、撤销提示（右下） | [html](html/ModsSafety.html) · [png](png/ModsSafety.png) |
| pop-closed | 关闭变化浮层后，启动区状态行显示变化数 | [html](html/ModsSafety--pop-closed.html) · [png](png/ModsSafety--pop-closed.png) |
| drawer-deps | 建议顺序抽屉：只修正顺序（原型写作“只修正依赖”） | [html](html/ModsSafety--drawer-deps.html) · [png](png/ModsSafety--drawer-deps.png) |
| drawer-category | 建议顺序抽屉：按类别整理 | [html](html/ModsSafety--drawer-category.html) · [png](png/ModsSafety--drawer-category.png) |
| applied | 应用建议顺序后的撤销提示 | [html](html/ModsSafety--applied.html) · [png](png/ModsSafety--applied.png) |
| toggle-toast | 停用一个模组后（单个开关不给撤销提示；右下角原有的提示按规则应当消失，原型没画出，见 features/mods-safety.md 第 2 节） | [html](html/ModsSafety--toggle-toast.html) · [png](png/ModsSafety--toggle-toast.png) |
| disable-all | 全部停用后的撤销提示 | [html](html/ModsSafety--disable-all.html) · [png](png/ModsSafety--disable-all.png) |

### CommandPalette · 命令面板与拼音搜索 (1320×900)

| 状态 | 说明 | 文件 |
| --- | --- | --- |
| 默认 | 命令面板，查询 hh（原型打开时就带着这个查询；空查询的“最近使用”没有参考图，按 features/command-palette.md 3.5 节做） | [html](html/CommandPalette.html) · [png](png/CommandPalette.png) |
| hh | 点提示胶囊 hh（拼音首字母，和默认状态相同） | [html](html/CommandPalette--hh.html) · [png](png/CommandPalette--hh.png) |
| hanhua | 查询 hanhua（全拼） | [html](html/CommandPalette--hanhua.html) · [png](png/CommandPalette--hanhua.png) |
| tno | 查询 tno（英文缩写） | [html](html/CommandPalette--tno.html) · [png](png/CommandPalette--tno.png) |
| qh | 查询 qh | [html](html/CommandPalette--qh.html) · [png](png/CommandPalette--qh.png) |
| ts | 查询 ts | [html](html/CommandPalette--ts.html) · [png](png/CommandPalette--ts.png) |
| closed | 关闭后的页面（标题栏入口） | [html](html/CommandPalette--closed.html) · [png](png/CommandPalette--closed.png) |

### CrashTriage · 崩溃二分排查 (1320×900)

| 状态 | 说明 | 文件 |
| --- | --- | --- |
| 默认 | 排查第 2 轮（第 1 轮答了“还会崩”） | [html](html/CrashTriage.html) · [png](png/CrashTriage.png) |
| round-2 | 第 2 轮又答“还会崩”后的第 3 轮 | [html](html/CrashTriage--round-2.html) · [png](png/CrashTriage--round-2.png) |
| found | 找出问题模组 | [html](html/CrashTriage--found.html) · [png](png/CrashTriage--found.png) |
| disabled | 停用问题模组后的撤销提示 | [html](html/CrashTriage--disabled.html) · [png](png/CrashTriage--disabled.png) |

### Onboarding · 首次启动引导 (1320×900)

| 状态 | 说明 | 文件 |
| --- | --- | --- |
| 默认 | 引导第 1 步：语言与游戏 | [html](html/Onboarding.html) · [png](png/Onboarding.png) |
| step-2 | 引导第 2 步 | [html](html/Onboarding--step-2.html) · [png](png/Onboarding--step-2.png) |
| step-3 | 引导第 3 步 | [html](html/Onboarding--step-3.html) · [png](png/Onboarding--step-3.png) |

### DropImport · 拖进来就导入 (1320×900)

| 状态 | 说明 | 文件 |
| --- | --- | --- |
| 默认 | 拖入时的覆盖层（模组 ZIP） | [html](html/DropImport.html) · [png](png/DropImport.png) |
| confirm | 松开后的确认对话框 | [html](html/DropImport--confirm.html) · [png](png/DropImport--confirm.png) |
| done | 导入完成提示 | [html](html/DropImport--done.html) · [png](png/DropImport--done.png) |
| playset | 拖入播放集 JSON | [html](html/DropImport--playset.html) · [png](png/DropImport--playset.png) |
| save | 拖入存档 | [html](html/DropImport--save.html) · [png](png/DropImport--save.png) |

### DesktopNotify · 托盘、系统通知、任务栏 (1200×640)

| 状态 | 说明 | 文件 |
| --- | --- | --- |
| 默认 | 托盘、系统通知、任务栏跳转列表 | [html](html/DesktopNotify.html) · [png](png/DesktopNotify.png) |

### I18nScale · 多语言余量与界面缩放 (1200×800)

| 状态 | 说明 | 文件 |
| --- | --- | --- |
| 默认 | 多语言余量与界面缩放 100% | [html](html/I18nScale.html) · [png](png/I18nScale.png) |
| scale-125 | 界面缩放 125% | [html](html/I18nScale--scale-125.html) · [png](png/I18nScale--scale-125.png) |

## 画布上的批注（原文）

画布上每块画板旁边的说明，按原文保留，只用来理解设计意图。其中有些说法后来被规范改掉了（例如第 9 条的“缺失的本体”“只修正依赖”，按 0.25.2 的规则改成了中性说明和“只修正顺序”），冲突时以规范为准。

### 页面

### 启动区：已定放在侧栏底部

**总览**

- 启动区常驻在侧栏底部：版本、播放集、启动模式和状态都在这里，任何页面都能直接启动。
- 只保留一套首页，以现在的紧凑首页为底；播放集只在启动区切换。
- 地图缩成“继续战役”卡片背后的纹理。
- 屏幕上只有一个金色主按钮，“检查并继续”用描边样式。

**模组管理**

- 行高 44px（原来 88px），正常状态不写字，只标出版本不匹配和文件缺失。
- 紧凑是默认，列表右上角可切回卡片。
- 导入/导出合成一个菜单；组合快照和覆盖检查改成右侧抽屉。
- 播放集在启动区切换，这里只留管理菜单。
- 来源筛选只剩“全部 / Steam 工坊 / 本地”。

**设置**

- 分区分成 5 组，每组一屏以内。
- 去掉了 Paradox 账户和 Paradox 模组位置；“账户”组改名为“Steam”，只管 Steam 客户端连接。
- “游戏安装”是“游戏”组的第一项。
- 分辨率这类游戏内设置归到“游戏”组，和启动器自己的设置分开。

**发现模组**

- 只接 Steam 创意工坊，不再支持 Paradox Mods，页面上没有来源切换。
- 顶部搜索和筛选，中间封面网格，右侧是“我的订阅”和“补齐当前播放集”。
- 外链按钮叫“在浏览器中打开”，不再和标签同名。

**无法启动和异常退出的原因直接写在按钮下面：禁用的按钮没有悬停提示，原因必须留在页面上。**

异常退出时多一个入口“找出导致崩溃的模组”，见第二轮想法 6。

**未采用（2026-11-29 定为侧栏底部），留作对照。这个方案横向空间更宽，能放下更长的播放集名字；代价是每页少 64px 高度，模组列表少一行半。**



### 第二轮：13 条改进想法（编号对应想法清单）

**战役档案 · 想法 1、2、3**

- 1 按当时的配置继续：卡片标出和上次游玩时的配置是否一致，一键切回当时的播放集、DLC 和游戏版本再启动；顶部提示还没绑定的存档。
- 2 冻结战役：把这局用到的模组复制成本地版本，以后的 Steam 更新不再影响存档；已经生效的更新无法回退，界面直接说明。
- 3 战役日志：每次游玩的时长、性能和备注挂到对应战役下。

**模组管理 · 想法 4、5、9**

- 4 撤销代替确认：移除、整体调整后右下角出现可撤销的提示条，最多叠放三条。
- 5 启动前看变化：启动区状态改成“自上次启动以来 N 处变化”，点开列出明细，可一键还原播放集。
- 9 依赖感知：行内标出依赖、缺失的本体和全面转化冲突；“建议顺序”分“只修正依赖”和“按类别整理”，先看前后对比，确认后才应用。

**命令面板 · 想法 7、8**

- 7 Ctrl+K 或标题栏中间的搜索框打开；页面、模组、播放集、操作都能搜，常用操作带快捷键提示。
- 8 拼音搜索：中文按全拼和首字母匹配，英文名按单词首字母匹配；试试 hh、hanhua、tno、qh、ts。
- 同一套匹配规则用在所有搜索框。

**崩溃二分排查 · 想法 6**

- 从启动区的“异常退出”进入。
- 每轮只启用一半模组，用临时播放集“排查 · 我的 1936”启动；你只回答“还会崩 / 没崩了”。
- 有依赖关系的模组绑在一起测试；原播放集不动，结束后删除临时播放集。
- 原型可以一路点到找出问题模组；答错了能退回上一轮。

**首次启动引导 · 想法 13**

- 三步：游戏目录、Steam、导入官方启动器的播放集；能自动检测的都已填好。
- 界面语言在右上角，第一屏就能改。
- 导入时跳过 Paradox Mods 的模组并说明原因。
- 可以跳过，之后在设置里补。

**拖进来就导入 · 想法 10**

- 任何页面都能拖入：ZIP 或文件夹 → 本地项目；播放集 JSON → 新播放集；.hoi4 存档 → 绑定到战役档案。
- 松开后先识别类型、检查依赖，确认之后才写入。
- 原型里点击虚线区域模拟松开；底部演示条可以换成播放集 JSON 或存档。

**托盘、系统通知、任务栏 · 想法 11**

- 游戏运行时启动器缩到托盘，托盘菜单显示运行时长。
- 异常退出、创意工坊更新完成时发系统通知，按钮直达对应页面。
- 任务栏右键可以直接启动最近的播放集。

**多语言余量与界面缩放 · 想法 12**

- 界面有 12 种语言；固定宽度的按钮在德语、俄语下会被截断。
- 改成最小宽度，放不下时启动模式换到第二行。
- 用把文字拉长 40% 的伪语言做检查。
- 设置里加 90%–125% 界面缩放，右下可以点着试。
