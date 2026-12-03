# 只换外观的页面：DLC 管理、游戏统计、本地项目

参考：`reference/png/Unchanged.png`（这块画板只有说明文字，没有画出这些页面）。

这三页这轮结构不动，只做下面几件事。战役档案有完整的新设计，见 `features/campaigns.md`。

## 1. 通用改法

- 套用新外壳：标准主内容区（`shell.md` 第 4 节）、H1 标题行、卡片外观、新按钮和输入组件（`components.md`）。
- 字号、间距、颜色全部换成 `design-tokens.md` 的变量；删掉页面里残留的裸色值。
- 页面里原来的金色实心按钮改为金色描边（侧栏启动按钮占用了唯一的实心位置）。
- 原来用确认框保护的、可以撤销的操作改为撤销提示（`components.md` 第 8 节）；不能撤销的保留确认，改用通用对话框。

## 2. DLC 管理（`page === "dlc"`，现有 `DlcPanel`）

- DLC 列表改用 44px 紧凑行（`components.md` 第 4 节）：类别图标块换成 28×28 的 DLC 图标（没有图标时用 `Package`）→ 名称 → 问题标签（未安装、无法匹配）→ 右侧启用开关（`aria-label="启用 {名称}"`）。
- 搜索、批量启停、“只看已启用”等现有功能保留，控件换新样式；批量启停执行后给撤销提示。
- 现有的空状态和搜索清除（`test:dlc-empty-ui`、`test:dlc-search-clear-ui` 覆盖的行为）保持不变。

## 3. 游戏统计（`page === "performance"`，现有 `GamePerformance`）

- 结构不动：开关、会话列表、会话详情（趋势图、指标）、备注、对比。
- 图表颜色改用变量：CPU 用 `--gold`，内存用 `--green`，网格线 `--divider`，坐标文字 `--faint`。
- 想法 3（战役日志）会把会话挂到战役下，这一页的会话列表增加一列“战役”（有对应战役时显示战役名），见 `features/campaigns.md` 第 4 节。

## 4. 本地项目（`page === "projects"`，现有 `ModProjects`）

- 结构不动：项目列表、详情、检查点、上游候选、合并。
- “创建本地模组”（`LocalModEditor`）从模组管理挪到这里：标题行右侧加 `btn-gold-outline`“创建本地模组”，点开沿用现有的编辑对话框。模组管理页不再有这个入口。
- 想法 2（冻结战役）生成的本地项目在列表里带 `pill-dim` 标签“冻结 · {战役名}”，见 `features/campaigns.md` 第 3 节。

## 5. 验收

- 三页在 1320×900 和 1000×740 下无横向滚动，标题行、卡片、按钮与新组件一致。
- 模组管理页找不到“创建本地模组”，本地项目页可以从标题行进入。
- `test:performance-ui`、`test:performance-notes-ui`、`test:performance-comparison-ui`、`test:projects-ui`、`test:project-delete-ui`、`test:dlc-empty-ui`、`test:dlc-search-clear-ui` 按新外观更新选择器后通过，断言的行为不变。
