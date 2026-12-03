# 设计变量

所有页面共用这一套变量。现有的变量定义在 `src/styles.css` 的 `:root`（0.21.1 起全局生效，见 `docs/global-theme.md`），名字保持不变；下面标“新增”的要加到同一个 `:root` 里。组件样式只引用变量，不再写裸色值（第三方内容、SVG 插图除外）。

## 1. 颜色

### 1.1 底色与面

| 变量 | 值 | 用在 | 状态 |
| --- | --- | --- | --- |
| `--bg` | `#111419` | 窗口底色、主内容区 | 现有 |
| `--titlebar` | `#0e1116` | 标题栏 | 现有 |
| `--titlebar-line` | `#1d2128` | 标题栏下边框 | 新增 |
| `--sidebar` | `#14171c` | 侧栏底色 | 新增 |
| `--sidebar-line` | `#232830` | 侧栏右边框 | 新增 |
| `--panel` | `#191d24` | 卡片、面板、启动区、抽屉、对话框 | 现有 |
| `--panel-inset` | `#15191f` | 嵌在面板里的区域、标题栏搜索框 | 现有 |
| `--panel-raised` | `#20252d` | 浮层、菜单、撤销提示、选中行 | 现有 |
| `--panel-selected` | `#1f242c` | 选中的战役卡片底色 | 新增 |
| `--menu` | `#1b1f25` | 系统托盘菜单、系统通知（桌面集成插图） | 新增 |
| `--field` | `#12171f` | 输入框、下拉框底色 | 现有 |
| `--hover` | `#2b3340` | 列表项悬停、菜单项悬停 | 现有 |
| `--nav-active` | `#232933` | 导航当前项底色 | 新增 |
| `--scrim` | `rgba(8, 10, 13, 0.55)` | 对话框遮罩 | 新增 |
| `--scrim-light` | `rgba(8, 10, 13, 0.5)` | 审阅抽屉遮罩 | 新增 |
| `--scrim-strong` | `rgba(8, 10, 13, 0.74)` | 拖入文件时的全窗口覆盖层 | 新增 |

### 1.2 线

| 变量 | 值 | 用在 | 状态 |
| --- | --- | --- | --- |
| `--line` | `#303640` | 按钮、输入框、抽屉左边框 | 现有 |
| `--line-strong` | `#424c5b` | 浮层、菜单、对话框边框；次要按钮悬停边框 | 现有 |
| `--card-line` | `#2a3039` | 卡片、启动区边框 | 新增 |
| `--divider` | `#262b33` | 导航分隔线、卡片内分隔线 | 新增 |
| `--row-line` | `#20252d` | 列表行之间的分隔线 | 新增 |

### 1.3 文字

| 变量 | 值 | 用在 | 状态 |
| --- | --- | --- | --- |
| `--text` | `#e9ebef` | 正文、标题、当前导航项 | 现有 |
| `--text-secondary` | `#c5ccd7` | 导航项、次要正文 | 现有 |
| `--muted` | `#9aa3b2` | 说明文字、标签名、H3 | 现有 |
| `--faint` | `#7f8b9c` | 计数、时间、占位符 | 现有 |
| `--text-disabled` | `#5d6675` | 禁用的上移/下移箭头等 | 新增 |

### 1.4 金色（强调色）

| 变量 | 值 | 用在 | 状态 |
| --- | --- | --- | --- |
| `--gold` | `#dfc38c` | 主按钮底色、描边按钮、链接、当前导航图标、焦点框 | 现有 |
| `--gold-hover` | `#efd6a8` | 金色元素悬停 | 现有 |
| `--gold-ink` | `#25221d` | 金色底上的文字 | 现有 |
| `--gold-split` | `#b49e72` | “启动游戏”和启动模式之间的分隔线 | 新增 |
| `--gold-soft` | `#dfc38c12` | 金色浅底 | 现有 |
| `--gold-line` | `#dfc38c30` | 金色细边 | 现有 |
| `--gold-badge-line` | `#dfc38c40` | 标题栏 IC 标和徽标的边框、发现存档横幅边框 | 新增 |
| `--gold-faint` | `#dfc38c0a` | 发现存档横幅底色、拖入覆盖层内框、引导页选中的选项卡片 | 新增 |
| `--gold-mid` | `#dfc38c80` | 崩溃排查“本轮启用”的格子和胶囊、排查中的播放集虚线框、引导页选中的选项卡片边框 | 新增 |
| `--gold-select` | `#dfc38c99` | 选中的战役卡片边框、命令面板按下的提示胶囊、拖入对照表的匹配行 | 新增 |

### 1.5 状态色

每种状态三个值：文字/图标、边框、浅底。新组件用新增的这组；旧组件里的 `--green-soft` 等先不动，换到新外观时再改。

| 状态 | 文字 | 边框 | 浅底 | 用在 |
| --- | --- | --- | --- | --- |
| 正常 OK | `--green` `#91c8ad` | `--ok-line` `#91c8ad55`（新增） | `--ok-tint` `#91c8ad14`（新增） | 配置一致、已下载、游戏已就绪 |
| 提醒 WARN | `--warning` `#e3c38b` | `--warn-line` `#e3c38b55`（新增） | `--warn-tint` `#e3c38b14`（新增） | 有更新、版本不匹配、顺序问题 |
| 问题 BAD | `--danger` `#efb2a8` | `--danger-line` `#85534f` | `--bad-tint` `#efb2a814`（新增） | 缺失、冲突、异常退出 |
| 中性 DIM | `--muted` | `--line` | 无 | 新绑定、未声明版本 |

圆点状态（启动区状态行、订阅列表）用 6px 实心圆，颜色同“文字”列。

| 变量（新增） | 值 | 用在 |
| --- | --- | --- |
| `--warn-row` | `#e3c38b0f` | 建议顺序抽屉里位置会变化的行 |

## 2. 字体与字号

字体沿用 `styles.css` 现有的按语言切换（`:root:lang(zh-TW)`、`ja`、`ko` 各有覆盖）。默认栈在现有基础上补 macOS 回退，便于在 Mac 上预览：

```css
font-family: "Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", -apple-system,
  BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", sans-serif;
```

等宽：`Consolas, "SF Mono", Menlo, monospace`（路径、文件名、退出码、快捷键）。

| 名称 | 字号 / 字重 / 行高 | 颜色 | 用在 |
| --- | --- | --- | --- |
| 基准 | 14px / 400 / 1.5 | `--text` | 全局默认 |
| H1 页面标题 | 20px / 600 / 1.3 | `--text` | 每页左上角标题 |
| 大标题 | 28px / 600 / 1.25 | `--text` | 总览“继续战役”卡片里的战役名 |
| H2 区块标题 | 16px / 600 | `--text` | 卡片、面板、抽屉标题 |
| H3 小节标题 | 13px / 600 | `--muted` | 卡片内的小节、设置项分组名 |
| 正文 | 13–14px / 400 | `--text` | 行内名称、说明 |
| 说明 | 13px / 400 | `--muted` | 标题下的一句话说明 |
| 小字 | 12px / 400 | `--muted` | 计数、元数据、状态行 |
| 标签 | 12px / 400 / 18px | 见状态色 | 行内标签 |
| 快捷键 | 11px / 16px 等宽 | `--text-secondary` | `<kbd>` |
| 品牌字 | 16px / 700，字距 0.14em | `--text` | 侧栏 IRONCLAD |
| 标题栏字 | 12px，字距 0.12em | `--text-secondary` | 标题栏 IRONCLAD |

数字较多的地方（时长、计数、百分比）加 `font-variant-numeric: tabular-nums`。

## 3. 间距

以 4px 为基本单位，常用值：2、4、6、8、10、12、14、16、20、24、28、32。

| 位置 | 值 |
| --- | --- |
| 主内容区内边距 | 上 24 / 左右 28 / 下 32 |
| 主内容区最大宽度 | 1120px，靠左 |
| 页面标题与第一块内容 | 16px |
| 卡片之间 | 16px |
| 卡片内边距 | 20px（总览“继续战役”这类大卡片 24px）；卡片内各行间距 8px，大卡片 12px |
| 侧栏内边距 | 上 16 / 左右 12 / 下 12 |
| 导航项之间 | 2px |
| 表单项之间 | 12px |
| 按钮之间 | 8px |

## 4. 圆角

| 值 | 用在 |
| --- | --- |
| 4px | 行内标签、`<kbd>`、标题栏 IC 标、菜单项 |
| 6px | 按钮、输入框、下拉框、导航项、菜单 |
| 8px | 撤销提示、托盘菜单、系统通知 |
| 10px | 卡片、面板、启动区、变化浮层 |
| 12px | 对话框、命令面板 |
| 999px | 胶囊标签、开关、圆点 |

## 5. 阴影

| 变量（新增） | 值 | 用在 |
| --- | --- | --- |
| `--shadow-menu` | `0 8px 24px rgba(0, 0, 0, 0.45)` | 下拉菜单、撤销提示 |
| `--shadow-popover` | `0 12px 32px rgba(0, 0, 0, 0.5)` | 变化浮层 |
| `--shadow-drawer` | `-16px 0 40px rgba(0, 0, 0, 0.45)` | 右侧抽屉 |
| `--shadow-dialog` | `0 24px 64px rgba(0, 0, 0, 0.6)` | 对话框、命令面板 |

卡片和面板不加阴影，只靠边框区分。

## 6. 层级

| z-index | 内容 |
| --- | --- |
| 8 | 下拉菜单（导入/导出、播放集操作、启动模式） |
| 10 | 工具抽屉（覆盖检查、组合快照，非模态） |
| 20 | 变化浮层 |
| 24 / 25 | 审阅抽屉的遮罩 / 抽屉本身（建议顺序） |
| 30 | 撤销提示栈 |
| 40 / 41 | 对话框遮罩 / 对话框、命令面板 |
| 42 | 对话框内的下拉菜单 |
| 45 | 拖入文件时的全窗口覆盖层 |

层级写成变量（`--z-menu: 8` 等），不要在组件里写裸数字。

## 7. 动效

原型是静态的，实现时统一：

- 悬停、按下、颜色变化：120ms ease-out。
- 菜单、浮层出现：120ms 淡入并从 4px 外移入；消失不加动画。
- 抽屉：160ms 从右侧滑入。
- 撤销提示：进入 160ms 自下而上；自动消失前不做倒计时动画。
- `prefers-reduced-motion: reduce` 时全部改为无动画。

## 8. 焦点与禁用

```css
:focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }
button:disabled { opacity: 0.35; cursor: not-allowed; }
```

禁用的按钮必须在旁边写明原因（见 `README.md` 全局规则）。

## 9. 图标

继续用 `lucide-react`（当前 0.468.0）。原型图标名和组件的对应：

| 原型 | lucide-react | 原型 | lucide-react |
| --- | --- | --- | --- |
| grid | `LayoutGrid` | refresh | `RefreshCw` |
| layers | `Layers3` | undo | `Undo2` |
| package | `Package` | upload | `Upload` |
| search | `Search` | external | `ExternalLink` |
| file | `FileText` | link | `Link` |
| activity | `Activity` | lock | `Lock` |
| folder | `Folder` | shield | `Shield` |
| settings | `Settings2` | flask | `FlaskConical` |
| check | `Check` | clock | `Clock` |
| x | `X` | bell | `Bell` |
| triangle | `TriangleAlert` | globe | `Globe` |
| chevron | `ChevronDown` | monitor | `Monitor` |
| chevron-up | `ChevronUp` | sort | `ListFilter` |
| arrow | `ArrowRight` | swap | `ArrowUpDown` |
| back | `ArrowLeft` | plus | `Plus` |
| play | `Play`（实心：`fill="currentColor"`，`strokeWidth={0}`） | volume / wifi | 只在桌面集成插图里出现，不需要 |

尺寸：导航 18px（线宽 1.7）；按钮内 14–16px（线宽 1.8）；行内状态 12–14px；标题栏 13–14px。图标一律 `aria-hidden`，含义由文字或 `aria-label` 表达。
