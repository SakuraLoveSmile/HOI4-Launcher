# 发现模组（`page === "discover"`）

参考：`reference/png/Discover.png`、`Discover--subscribed.png`。

现有实现：`src/SteamWorkshop.jsx`（浏览、“我的订阅”标签页、右侧订阅列表、补齐预设模组）、`src/SteamMissingMods.jsx`、`src/workshop.css`；Paradox 一侧的 `ModCatalog.jsx`、`PdxDownloads.jsx`、`PdxSubscriptions.jsx` 和来源切换（`onlineSource`、`sourceNavigation`）在 P3 不再渲染，P5 删除文件（合同第 16 节）。

## 1. 变化概要

- 只接 Steam 创意工坊，页面上没有来源切换。
- 顶部搜索和筛选，中间封面网格，右栏是“我的订阅”和“补齐当前播放集”。
- 外链按钮叫“在浏览器中打开”，不再和标签同名。
- 原来单独的“我的订阅”标签页并入右栏列表。

## 2. 布局

主内容区标准布局，但内层最大宽度 1400px（封面网格需要更宽）。

### 2.1 标题行

`header`：`display:flex; flex-wrap:wrap; align-items:center; gap:12px 16px`。H1“发现模组”，后接 13px `--muted`“Steam 创意工坊”；右侧（`margin-left:auto`）连接状态：6px 圆点 + 12px `--muted` 文字。已连接：绿点 +“已连接 Steam · {账户名}”；未连接：灰点 +“未连接 Steam”。

### 2.2 工具栏

一行，`flex-wrap:wrap`，间距 8，控件高 36：

1. 搜索框（`flex:1 1 280px`）：`aria-label` 与占位符都是“搜索 Steam 创意工坊”，回车或点“搜索”按钮提交。
2. 次要按钮“搜索”。
3. 下拉框 `aria-label="分类"`：选项来自现有 `src/workshop-filters.json` 的 `categories`（原型里的分类名是示意）。
4. 下拉框 `aria-label="排序"`：选项来自 `sorts`。
5. 下拉框 `aria-label="时间范围"`：只在排序为“本周热门”“热门趋势”时出现，选项来自 `trendDays`。
6. 次要按钮“更多筛选”（`ListFilter` 图标）：展开下拉菜单，放语言筛选（`languages`：全部语言 / 仅中文内容 / 非中文内容）等现有的其余筛选。
7. 最右（`margin-left:auto`）文字按钮“在浏览器中打开”（`ExternalLink` 14px，`--muted`，无边框）：用现有的外链能力打开创意工坊。

### 2.3 内容区

两栏：`display:flex; flex-wrap:wrap; align-items:flex-start; gap:16px`。

**左：搜索结果** `section aria-label="搜索结果"`（`flex:999 1 560px; min-width:0`，纵向间距 12）

- 结果说明：12px `--muted`“按{排序名}排序 · 第 {0} 页”；加载中写“正在浏览模组…”（0.30 已修过的行为，保留）。
- 封面网格：`grid-template-columns:repeat(auto-fill, minmax(200px, 1fr)); gap:16px`。
- 卡片：卡片外观、`overflow:hidden`、纵向 flex。
  - 封面：16:9，图片铺满（现有的封面加载与失败回退）；没有封面时用 `--panel-raised` 底 + 居中的 `Package` 图标。
  - 正文：内边距 12、间距 4。标题 14px/600、行高 1.4、最多两行（`-webkit-line-clamp:2`）、最小高 40，`title` 放全名；元数据 12px `--muted`“{分类} · 更新于 {MM/DD}”。
  - 操作（上边距 8）：未订阅为整宽描边按钮“订阅”（高 32，1px `--line`，金色字）；已订阅为绿色 `Check` +“已订阅”（13px，不可点）；订阅中按钮显示“正在订阅…”。点击卡片其余部分打开详情（沿用现有）。
- 分页：网格下方居中，`icon-btn`“上一页”/“下一页”（`aria-label`）+ 页码按钮（当前页 `--nav-active` 底）+ 省略号。

**右：订阅栏** `aside aria-label="Steam 订阅"`（`flex:1 1 280px; max-width:340px; min-width:0`，纵向间距 16）

1. **我的订阅** 卡片（内边距 14px 16px）：H2“我的订阅” + 12px `--muted`“{0} 个模组”；搜索框“按名称或 Workshop ID”；列表（最多高 420，超出滚动），每行内边距 10 0、下边框 `--row-line`：名称（13px 单行省略）+ 右侧状态（12px）：
   - 已下载：`--green`“已下载”
   - 更新中：金色“更新中 {0}%”，下一行 4px 高进度条（`role="progressbar"`，`aria-label` 为模组名）
   - 等待下载：`--muted`“等待下载”
   - 数据：现有的订阅列表与下载状态（`steam-workshop.cjs` 的订阅读取）。
2. **补齐当前播放集** 卡片：H2“补齐当前播放集”。没有缺失时一行 `--muted`““{播放集名}”没有缺失的 Steam 模组。”；有缺失时列出缺失项（名称 + Workshop ID），下方 `btn-gold-outline`“订阅并下载缺失模组”，走现有的 `prepareSteamMissingMods` → 审阅 → `commitSteamMissingMods` 流程（`docs/steam-missing-mods.md`）。

## 3. 状态

| 状态 | 显示 |
| --- | --- |
| 未连接 Steam | 工具栏和网格位置换成提示条：“连接正在运行的 Steam 客户端后，可以浏览、订阅和更新创意工坊模组。”+ `btn-gold-outline`“连接 Steam”；右栏的两张卡片仍显示（订阅列表为空时写“连接 Steam 后显示订阅。”） |
| 浏览失败 | 网格位置显示现有错误文案 + 次要按钮“重试” |
| 无结果 | “没有找到匹配的模组。”+ 次要按钮“清除搜索” |
| 订阅后 | 卡片变“已订阅”，右栏列表顶部多一行“等待下载”，计数加 1（`Discover--subscribed.png`） |

## 4. 验收

- 与 `Discover.png` 一致；页面上没有任何 Paradox Mods 的文字或入口（P3 完成后）。
- 1000×740 时右栏落到网格下方（自然换行），网格至少两列。
- 封面 CSP 只保留 Steam 需要的来源；P5 删除代码时再删 Paradox 封面域名（`index.html` 的 `img-src` 里 `modscontent.paradox-interactive.com`）。
- `npm run test:workshop-ui`、`test:steam-missing-ui` 按新结构更新并通过；`test:catalog-search-ui` 随 Paradox 目录一起删除或改为 Steam 搜索测试（P5）。
