# UI 重构设计包

这是 Roadmap 3（界面重构）的设计规范。计划和验收在 [`docs/roadmap-3.md`](../roadmap-3.md)，接口和数据合同在 [`docs/roadmap-3-contract.md`](../roadmap-3-contract.md)。三份文件加上这个目录，就是实现所需的全部信息；不需要访问原型画布。

## 阅读顺序

1. [`reference/README.md`](reference/README.md)：原型导出的截图和静态网页，先看图对上整体样子。
2. [`design-tokens.md`](design-tokens.md)：颜色、字号、间距、圆角、阴影、层级。所有页面共用。
3. [`shell.md`](shell.md)：标题栏、侧栏、导航、侧栏底部启动区、主内容区、窗口宽度断点。
4. [`components.md`](components.md)：按钮、标签、开关、行、卡片、菜单、浮层、抽屉、对话框、撤销提示等。
5. 页面规范（第一轮布局）：
   - [`pages/home.md`](pages/home.md) 总览
   - [`pages/mods.md`](pages/mods.md) 模组管理
   - [`pages/settings.md`](pages/settings.md) 设置
   - [`pages/discover.md`](pages/discover.md) 发现模组
   - [`pages/other-pages.md`](pages/other-pages.md) DLC 管理、游戏统计、本地项目（只换外观）
6. 功能规范（第二轮 13 条想法，编号沿用想法清单）：
   - [`features/campaigns.md`](features/campaigns.md) 1 按当时的配置继续、2 冻结战役、3 战役日志
   - [`features/mods-safety.md`](features/mods-safety.md) 4 撤销代替确认、5 启动前看变化、9 依赖感知
   - [`features/crash-triage.md`](features/crash-triage.md) 6 崩溃二分排查
   - [`features/command-palette.md`](features/command-palette.md) 7 命令面板、8 拼音搜索
   - [`features/drop-import.md`](features/drop-import.md) 10 拖进来就导入
   - [`features/desktop-integration.md`](features/desktop-integration.md) 11 托盘、系统通知、任务栏
   - [`features/i18n-scale.md`](features/i18n-scale.md) 12 多语言余量与界面缩放
   - [`features/onboarding.md`](features/onboarding.md) 13 首次启动引导

## 依据的优先顺序

同一件事在几处说法不同时，按下面的顺序取：

1. `docs/roadmap-3-contract.md`：数据从哪来、接口叫什么、能做什么不能做什么。
2. 这个目录里的规范文字：行为、状态、边界情况、文案规则。
3. `reference/html/`：尺寸、颜色、间距、文案原文。
4. `reference/png/`：整体观感。macOS 上截的图，字体和 Windows 略有不同。

规范没写到、原型也没画到的情况，沿用当前代码的行为，并在交付记录里写明。

## 全局规则

- **一屏只有一个金色实心按钮。** 侧栏底部的“启动游戏”占用了这个位置，所以页面里的主要操作一律用金色描边按钮（`components.md` 的 `btn-gold-outline`）。只有不显示启动区的页面（首次启动引导、对话框内部）才能再用金色实心按钮。
- **禁用的按钮旁边必须写出原因。** 禁用按钮没有悬停提示，原因写在按钮下方或同一行。
- **只支持 Steam 创意工坊。** 界面上不再出现 Paradox Mods 的入口、来源筛选或账户（P3 重做页面时去掉入口，P5 删除代码，见合同第 16 节）。
- **文案就是 i18n 键。** 所有中文文案用 `t("中文原文")` 或 `<T id="中文原文" />`，并在 11 个语言文件里补上译文，规则见 `docs/launcher-i18n.md` 和合同第 9 节。
- **原型里的数据都是示例。** 模组名、存档名、时长、大小、变化条数都换成真实数据；数据拿不到时按规范里的空状态处理，不要编造。
- **键盘可达。** 每个可点的东西都能用 Tab 到达，焦点框统一为 2px 金色、外扩 2px；对话框、抽屉、浮层打开时焦点移进去，关闭后回到触发它的控件；Esc 关闭最上层的浮层。
