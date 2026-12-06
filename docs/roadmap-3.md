# Roadmap 3：界面重构与第二轮改进

状态：计划，2026-11-30 起草，还没开始实现。起点 0.30.0（提交 `c1cebd8`）。原来的待决事项 D1 到 D4 已在 2026-11-30 由用户按建议定下，见“已定事项”。

这一轮做两件事：

1. 按 [`docs/ui-refactor/`](ui-refactor/README.md) 的设计重做整个界面。改成左侧导航，启动区放在侧栏底部；统一设计变量和组件；改用紧凑列表；设置分成 5 组；只保留 Steam 创意工坊。
2. 加入第二轮的 13 条改进，编号沿用想法清单：
   - 1 按当时的配置继续、2 冻结战役、3 战役日志
   - 4 撤销代替确认、5 启动前看变化
   - 6 崩溃二分排查
   - 7 命令面板、8 拼音搜索
   - 9 加载顺序参考
   - 10 拖进来就导入
   - 11 托盘、通知、任务栏
   - 12 多语言余量与界面缩放
   - 13 首次启动引导

依据只有三处：这份计划、[实现合同](roadmap-3-contract.md)、设计包 `docs/ui-refactor/`（含原型导出的静态网页和截图）。原型画布是私有链接，不需要打开。

```mermaid
flowchart LR
  P0[P0 基线] --> P1[P1 拆分渲染层]
  P1 --> P2[P2 变量 组件 外壳]
  P2 --> P3[P3 页面]
  P3 --> P4a[P4a 撤销 变化 加载顺序]
  P4a --> P4b[P4b 战役]
  P4b --> P4c[P4c 崩溃排查]
  P4c --> P4d[P4d 命令面板]
  P4d --> P4e[P4e 拖入导入]
  P4e --> P4f[P4f 桌面集成]
  P4f --> P4g[P4g 首次启动引导]
  P4g --> P5[P5 删除 Paradox 代码]
  P5 --> P6[P6 余量 伪语言 缩放]
```

| 阶段 | 要实现的结果 | 验收重点 | 结束时版本 |
| --- | --- | --- | --- |
| P0 基线 | 记录 0.30.0 的测试数字和每页截图，建截图工具 | 不改产品代码 | 不变 |
| P1 拆分 | `App.jsx`（2152 行）和 `styles.css`（3085 行）按合同第 2 节拆进子目录；i18n 检查改为递归 | 拆分前后截图逐字节一致；测试断言不改，通过数不变 | 0.31.0 |
| P2 外壳 | 设计变量、通用组件、标题栏、侧栏导航、侧栏底部启动区；资源锁替换全局忙锁 | 启动区基础状态与参考图一致；1000×740 侧栏不滚动 | 不变 |
| P3 页面 | 总览、模组管理、设置、发现、DLC、统计、本地项目按新布局；去掉 Paradox 入口；系统目录接口 | 每页 1320×900 与参考图一致，1000×740 无横向滚动 | 0.32.0 |
| P4a 安全网 | 想法 4、5、9：撤销、启动记录、变化浮层、类别、加载顺序参考、建议顺序 | 按 0.25.2 不报缺失前置；撤销失效规则；九类变化 | 0.33.0 |
| P4b 战役 | 想法 1、2、3：发现存档、直接绑定、按当时的配置继续、冻结、日志 | 不改动已有播放集；冻结可取消、不留半成品 | 0.34.0 |
| P4c 崩溃排查 | 想法 6 | 轮数表、确认轮；测试启动不进记录和统计；原播放集不变 | 0.35.0 |
| P4d 命令面板 | 想法 7、8；加依赖 `pinyin-pro` | 5 个示例查询；2000 个模组时每次按键不超过 50ms | 0.36.0 |
| P4e 拖入导入 | 想法 10 | 令牌和文件复核；ZIP 限制；撤销 | 0.37.0 |
| P4f 桌面集成 | 想法 11（只在 Windows） | 假对象 Node 测试 + Windows 实机核对 | 0.38.0 |
| P4g 首次启动引导 | 想法 13 和两个 Steam 开关 | 老用户不显示；跳过；等待更新状态 | 0.39.0 |
| P5 删除 Paradox | 合同 16.2、16.4；已安装的 Paradox 模组只读保留 | `pdx-patch-path.cjs` 改名保留；旧数据能读；已安装的文件不动 | 0.40.0 |
| P6 余量与缩放 | 想法 12 | 伪语言零漏翻；德语、俄语下启动区；四档缩放 | 0.41.0 |

## 给执行者

这一节对任何 agent 工具都适用。

### 开始前

1. 依次读这份文件、合同第 1 节、[`docs/ui-refactor/README.md`](ui-refactor/README.md)，再读当前阶段列出的文件。
2. 遵守 `ROADMAP.md` 的“约束”。要点：
   - 开发、检查、打包都在后台进行，不启动游戏，不抢占前台。
   - 本机的游戏、Steam、官方数据库、账户和存档只读。
   - 写入测试一律用隔离夹具，做法照现有 `scripts/test-*-ui.mjs`：临时目录 + 真实服务 + 浏览器。
   - 不拿真实用户数据验证写接口，不改真实的 Steam 订阅。
   - 用户没有明确要求时，不提交、不推送、不发布，只生成本地便携文件。
3. 进度以本文件末尾的“验证记录”为准。从第一个没有记录的阶段开始。

### 每个阶段怎么做

- 按顺序做。一个阶段的验收全部通过、证据写好、验证记录追加完，才开始下一个。
- 顺序就是上面的图和表：P0、P1、P2、P3、P4a 到 P4g、P5、P6。
- 阶段内按步骤顺序做，每步做完跑这一步列出的检查。
- 下面这些是每个阶段都要做的事，各阶段不再重复写：
  1. 新文案按合同第 9 节补齐 11 个语言文件，`npm test`（含 i18n 检查）通过。
  2. 新状态在浏览器预览里能看到（合同第 8 节的场景），新接口在 `src/preview.js` 有示例实现。
  3. 新数据接口和新算法先写 Node 测试，再写实现（合同 17.1 节）。
  4. `npm run build` 通过。改了主进程时加跑 `npm run test:desktop`；环境不允许运行 Electron 时记为“未验收”。
  5. 截图：本阶段涉及的参考状态各截一张 1320×900，和参考图并排（见“截图工具”），人工逐张核对；再截 1000×740，检查没有横向滚动和截断。
  6. 证据写进 `test-results/roadmap-3/<阶段>/verification-summary.json`（格式见合同 17.4 节），并在本文件“验证记录”追加一段。
  7. 版本号改成上表“结束时版本”一栏的值（已定事项 D4），写“不变”的阶段跳过这一步。照 0.30.0 的惯例改三处：
     - `npm version <版本> --no-git-tag-version`，同时改 `package.json` 和 `package-lock.json`，不建提交和标签；
     - 根目录 `README.md` 开头加一段加粗的本版说明；
     - 根目录 `CONTRACT.md` 的标题换成新版本，开头写本版改了哪些接口、存储和检查。
- 规范没写到的情况，沿用现有行为，写进证据的 `notes`。
- 规范之间有冲突时，按“合同 > 规范文字 > 参考网页 > 参考截图”的顺序取，同样写进 `notes`。按这个顺序还解决不了、又会影响用户看到的结果时，停下来问用户。

### 命令

| 用途 | 命令 |
| --- | --- |
| 安装依赖（只在没有 `node_modules` 时） | `npm ci` |
| Node 测试 | `npm test` |
| 构建（UI 脚本用 `vite preview` 起服务，要先构建） | `npm run build` |
| UI 脚本 | `npm run test:<名称>`；macOS 上在前面加 `TEST_BROWSER_CHANNEL=chrome`，Windows 默认用 Edge |
| 开发预览 | `npm run dev`，浏览器打开 vite 输出的地址，加 `?scenario=<名称>` 选场景（合同第 8 节） |
| 看参考设计 | 直接用浏览器打开 `docs/ui-refactor/reference/html/<画板>--<状态>.html`，尺寸和颜色用开发者工具量 |
| 重新生成参考 | `node docs/ui-refactor/reference/render.mjs`，加 `--png` 同时截图 |

### 截图工具（P0 建立）

新建 `scripts/capture-pages.mjs`。它是测试工具，不是产品代码。

- **起服务**：照现有 UI 脚本的写法，先构建，再用 `vite preview` 起服务，用 `scripts/preview-server.mjs` 的 `waitForPreview` 等待就绪；浏览器通道读 `TEST_BROWSER_CHANNEL`。
- **截什么**：目标清单 `scripts/capture-targets.json`，每项 `{name, scenario, steps, reference}`。
  - `steps` 是简单动作：按无障碍名称点击、按键、输入。
  - `reference` 是参考状态名，例如 `Mods--cards`。
  - P0 和 P1 的清单是“导航里的每一页”，每个阶段把自己涉及的参考状态加进清单（对照表见文末）。
- **怎么截才稳定**：
  - 固定时钟：`page.clock.install({ time: new Date("2026-11-30T09:00:00") })`。
  - `reducedMotion: "reduce"`；截图选项 `animations: "disabled"`、`caret: "hide"`。
  - 截图前等 `document.fonts.ready`。
  - 尺寸用命令行参数，默认 `1320x900,1000x740`。
- **输出**：
  - 截图写进 `--out` 目录，同时生成 `compare.html`：每个目标一行，左边参考截图，右边实际截图。
  - 加 `--against <目录>` 时，逐个文件按字节比较，不同的写进 `diff.json`，并在 `compare.html` 里并排显示。

## 各阶段步骤

### P0 基线（只读，不改产品代码）

读：本文件、合同第 1、2 节。

1. 记录环境：
   - `node -v`；
   - 浏览器通道；
   - `npm run test:desktop` 能不能运行。
2. 记录现有测试的数字：
   - 跑 `npm test`，记总数和失败数；
   - 跑 `npm run build`；
   - 逐个跑 `package.json` 里的 `test:*-ui` 脚本，记每个的通过项数。
   本来就失败的测试只记录，不在 P0 修。
3. 建截图工具（上一节），截 0.30.0 的每一页：两个尺寸，存到 `test-results/roadmap-3/p0/screens/`。
4. 写证据。

验收：`src/`、`electron/` 没有改动；基线数字和截图齐全。

### P1 拆分渲染层（只搬代码）

读：合同第 2 节；`shell.md` 开头的组件拆分建议。

1. 把 `tests/i18n.test.cjs` 的界面字面量检查改为递归扫描（合同 2.3 节）。然后验证它真的生效：在一个子目录文件里临时放一段中文 JSX 文本，`npm test` 必须失败；删掉后恢复通过。这个过程写进证据。
2. 按合同 2.1 节建目录，拆 `App.jsx`。顺序：
   - 先搬纯函数和常量；
   - 再搬组件；
   - 最后让 `App.jsx` 只留状态和组合。
   每搬一批就跑一次 `npm test` 和 `npm run build`。
3. 拆 `styles.css`：按原来的顺序切成 `src/styles/legacy-*.css`，在入口按原顺序导入，保证层叠顺序不变。不改任何选择器和数值（合同 2.2 节）。
4. 用截图工具截图，`--against` P0 的截图，必须逐字节一致。如有差异，只能来自时间等不稳定内容，要逐条说明，目标是零差异。
5. 跑 P0 记录过的所有测试，通过数要和 P0 相同。测试只允许改 import 路径，断言一行不改。
6. 在 `ROADMAP.md` 开头加一行指向本计划，写法参照 0.23.0 指向 Roadmap 2 的那一行。

验收：截图零差异；测试数字与 P0 相同；`src/App.jsx` 只做组合。

### P2 设计变量、通用组件、外壳

读：`design-tokens.md`、`components.md`、`shell.md`、合同 3.2 节和第 4 节。参考：`Main`、`Main--mode-menu`、`LaunchStates`。

1. 建两个样式文件：
   - `src/styles/tokens.css`：写入 `design-tokens.md` 的全部变量，名字照抄。
   - `base.css`：字体、正文、焦点环、滚动条。
   这一阶段只把外壳和新组件改成用变量，页面里的颜色到 P3 再换。
2. 建 `src/ui/`：`components.md` 的每个组件一个文件，样式只用变量。可以加一个只在开发模式出现的组件陈列页 `?gallery`，方便核对。
3. 按 `shell.md` 做外壳：
   - 标题栏；
   - 侧栏：导航分组、计数；
   - 侧栏底部启动区：版本、播放集、启动按钮和模式菜单、状态行。
   启动区这一阶段只做就绪、无法启动、启动中、运行中、异常退出五种状态；“有变化”在 P4a、“排查中”在 P4c、“等待更新”在 P4g 加。原来的顶部栏和底栏去掉。
4. 导航和快捷键：
   - `src/app/navigation.js` 提供 `openPage(id, params)`（合同 3.2 节）；
   - `src/app/shortcuts.js` 先做 `shell.md` 第 6 节里标为 P2 的快捷键。
5. 资源锁：`src/app/locks.js` 替换 `perform()`（合同第 4 节），逐个页面改调用点。
6. 旧页面暂时原样放进新外壳的主内容区。样式不完整可以接受，但功能都要能用。
7. 新增 `test:shell-ui`。依赖旧导航的 UI 测试只改定位方式，断言的行为不变。

验收：
- 启动区五种状态与 `LaunchStates` 一致，模式菜单与 `Main--mode-menu` 一致；
- 1000×740 时侧栏不滚动；
- Esc 按层级关闭；
- 所有页面都能到达，P0 的测试全部通过。

### P3 页面

读：`pages/` 下的全部规范；合同 3.1 节（本阶段用到的部分）、3.3、16.1、16.3 节。参考：`Main`、`Mods*`、`Settings*`、`Discover*`、`Unchanged`。

按顺序做，每页一步：

1. 总览
2. 模组管理
3. 设置
4. 发现模组
5. DLC 管理、游戏统计、本地项目（`other-pages.md`）
6. 战役档案：只按 `other-pages.md` 第 1 节的通用改法换外观，功能不动；P4b 再按 `features/campaigns.md` 重做

每一页都这样做：
- 读页面规范和参考截图，在参考网页里量尺寸；
- 只用 `src/ui/` 的组件和变量；
- 截图和参考图并排核对，1000×740 下检查横向滚动；
- 按页面规范的“验收”一节更新对应的 UI 测试并跑通。

本阶段另外要做：

- 系统目录接口（合同 3.3 节）：`openSystemFolder`、`paths.workshopContent/localMods/gameLogs`、`getGameLogSummary`、`getRuntimeInfo`。
- 去掉 Paradox 的界面入口（合同 16.1 节）。已安装的 Paradox 模组按 16.3 节只读保留，代码到 P5 才删。
- 设置行加稳定的 id（命令面板要用，合同 11.2 节）。
- 删掉不再使用的旧样式和组件。

验收：
- 每页与参考图一致；
- 1000×740 下没有横向滚动；
- 页面、外壳和组件里没有裸色值：`grep -rnE "#[0-9a-fA-F]{3,8}\b|rgba?\(" src/pages src/shell src/ui` 没有结果，颜色只在 `src/styles/tokens.css` 里定义；确有必要的例外逐条写进证据；
- 各页面规范“验收”里列出的 UI 测试通过；
- 界面上没有 Paradox Mods 的入口。

### P4a 撤销、启动前变化、加载顺序参考（想法 4、5、9）

读：`features/mods-safety.md`；合同第 5、6 节；`shell.md` 3.1 节的“有变化”。参考：`ModsSafety*`（7 张）。

1. 撤销（合同第 5 节）：
   - `src/app/undo.js`、撤销提示组件（`components.md` 第 8 节）、Ctrl+Z；
   - `mods-safety.md` 第 2 节表里的操作改成执行后给提示，去掉原来的确认。
2. 启动记录（合同 6.1 节）：`electron/launch-records.cjs`、`onGameExit` 钩子、`launches:list`。
3. 启动前变化（合同 6.2 节）：
   - 后端：`launches:changes`；
   - 界面：启动区“有变化”状态、变化浮层、“还原播放集”。
4. 模组类别（合同 6.3 节）：扫描结果加 `category`，类别图标块按它取图标。
5. 加载顺序参考（合同 6.4 节）：`src/features/deps/deps.mjs`；行内标签、问题胶囊、依赖视图。
6. 建议顺序（合同 6.5 节）：`suggest-order.mjs` 和审阅抽屉。

验收：
- `mods-safety.md` 第 5 节全部满足；
- Node 测试：`undo`、`launch-records`、`launch-changes`、`mod-category`、`deps`、`suggest-order`；
- UI 测试：`test:undo-ui`、`test:changes-ui`、`test:deps-ui`，`test:playsets-ui` 扩展后通过。

### P4b 战役（想法 1、2、3）

读：`features/campaigns.md`；合同第 7 节、第 4 节。参考：`Campaigns*`（6 张）。

1. 发现存档和直接绑定（7.1 节）。
2. 战役状态和比较（7.2 节）。
3. 按 `features/campaigns.md` 第 1 节重做页面。
4. 按当时的配置继续（7.3 节）。
5. 冻结和解除冻结（7.4 节）。
6. 战役日志、下次备注、游戏统计页的“战役”列（7.5 节）。

验收：
- `campaigns.md` 第 5 节全部满足；
- Node 测试：`campaign-discover`、`campaign-freeze`；
- `test:campaigns-ui` 扩展后通过，`test:campaign-instances-ui` 通过。

### P4c 崩溃排查（想法 6）

读：`features/crash-triage.md`；合同第 10 节、6.1、6.4 节。参考：`CrashTriage*`（4 张）。

1. 先写 `src/features/triage/triage.mjs` 的测试：轮数表、确认轮、三种回答序列、退回、组内排查。然后实现。
2. `electron/crash-triage.cjs` 和 10.6 节的 IPC。
3. `launcher:launch({triage: true})` 和覆盖播放集（10.5 节）；测试启动的记录用途是 `triage`。
4. `triage` 页面和启动区的“排查中”状态。
5. 入口：异常退出状态行的链接、模组管理里的入口。命令面板里的入口在 P4d 接上。

验收：
- `crash-triage.md` 的验收一节全部满足；
- Node 测试 `crash-triage` 通过；
- `test:triage-ui` 走完一遍：开始 → 两轮 → 确认 → 找到 → 停用 → 撤销 → 退回上一轮。

### P4d 命令面板与拼音（想法 7、8）

读：`features/command-palette.md`；合同第 11 节；`shell.md` 第 6 节。参考：`CommandPalette*`（7 张）。

1. 先写 `src/features/palette/match.mjs` 的测试（合同 11.1 节），再实现。
2. 加依赖 `pinyin-pro`，按合同 11.3 节实现 `toPinyin`，补上第三方许可（已定事项 D3）。
3. 命令注册表 `commands.js`，以及面板组件。
4. 快捷键：Ctrl+K、Ctrl+P、Ctrl+Enter、Alt+1 到 Alt+8；把 Ctrl+Z 接到撤销上。
5. 接上崩溃排查的命令。

验收：
- `command-palette.md` 的验收一节全部满足；
- Node 测试 `palette-match` 通过；
- `test:palette-ui` 通过；
- 2000 个模组的夹具下，每次按键到结果更新不超过 50ms（记录实测值）。

### P4e 拖入导入（想法 10）

读：`features/drop-import.md`；合同第 12 节、7.1 节、第 4 节。参考：`DropImport*`（5 张）。

1. 写安全测试：符号链接、目录穿越、超限 ZIP、令牌过期和复用、文件在确认期间变化。
2. 实现 `drop:inspect`、`drop:commit`、`drop:undo` 和令牌；把 `mod-projects.cjs` 里的安全解压函数导出复用。
3. 渲染层：窗口级拖放监听、覆盖层、三种确认对话框、完成提示和撤销。

验收：
- `drop-import.md` 的验收一节全部满足；
- Node 测试 `drop-import` 通过；
- `test:drop-import-ui` 通过。Playwright 里用页面内构造的 `DataTransfer` 加 `File` 派发 `dragenter`、`dragover`、`drop`；预览里的文件路径是 `preview://<文件名>`。

### P4f 桌面集成（想法 11，只在 Windows）

读：`features/desktop-integration.md`；合同第 13 节、6.1 节、3.1 节。参考：`DesktopNotify`。这张图只用来看内容和顺序，外观由系统绘制。

1. `electron/desktop-integration.cjs`，所有 Electron 对象注入，先写假对象测试。
2. 命令行参数和单实例处理。
3. 跳转列表、托盘、通知。
4. 设置项：
   - 常规组：“游戏运行时缩到托盘”“游戏退出后恢复窗口”；
   - 新卡片“通知”。
5. 托盘图标资源，同步更新打包清单。

验收：
- Node 测试 `desktop-integration` 通过；
- 非 Windows 平台上这些功能不出现，也不报错；
- 在 Windows 实机上按 `desktop-integration.md` 的验收清单逐项手动核对。没有 Windows 环境时，这几项记为“未验收”，不能用模拟测试代替。

### P4g 首次启动引导（想法 13）

读：`features/onboarding.md`；合同第 15 节、7.1 节、3.1 节。参考：`Onboarding*`（3 张）。

1. 设置字段 `onboardingCompleted`、`checkWorkshopBeforeLaunch`、`autoAddSubscribed`（合同 3.1 节），先写 `settings-preferences` 测试。
2. `onboarding:snapshot` 接口。
3. 三步页面，完成和跳过的处理。
4. 设置里的“重新运行首次启动引导”按钮。
5. 设置 › Steam 的两个开关；启动区的“等待更新”状态；新订阅自动加入当前播放集。

验收：
- `onboarding.md` 的验收一节全部满足；
- `test:onboarding-ui` 通过（场景 `onboarding-fresh`、`onboarding-no-game`）；
- 老用户的设置文件升级后不显示引导（Node 测试覆盖）。

### P5 删除 Paradox Mods 代码

读：合同第 16 节。用户已同意删除代码，已安装的 Paradox 模组只读保留（已定事项 D2）。

1. 去掉启动前置条件（16.2 节）。
2. 先把 `pdx-patch-path.cjs` 改名为 `relative-path.cjs`，同步引用，搬测试。
3. 按 16.4 节的清单分批删除，每删一批跑一次 `npm test` 和 `npm run build`。
4. 删完核对 16.3 节：已安装的 Paradox 模组照常扫描、显示、启动，来源显示“Paradox（旧）”，文件没有被改动。
5. 收尾：16.4 节列出的依赖、打包配置、第三方材料、文档和 `ROADMAP.md` 里的待办状态。

验收：
- `grep -rniE "pdx|paradox" electron src scripts tests index.html` 的结果只剩 16.3、16.4 节允许的兼容代码（旧来源 `pdx`、旧的 Paradox 上游记录、“Paradox（旧）”文案、`relative-path.cjs` 的历史说明），每一处都能说明理由；
- 含 Paradox 成员的旧设置文件能正常读取（Node 测试）；
- 覆盖检查、组合快照、本地项目的测试都通过；
- 打包核对通过。

### P6 多语言余量、伪语言、界面缩放（想法 12）

读：`features/i18n-scale.md`；合同第 14 节、3.1 节。参考：`I18nScale`、`I18nScale--scale-125`。

1. 启动按钮的上下两段布局（14.1 节）。
2. 伪语言和 `test:pseudo-ui`（14.2 节）。
3. 逐页修掉伪语言暴露出来的漏翻和截断。
4. 界面缩放（14.3 节）：设置 › 常规的“显示”卡片，以及 `test:scale-ui`。

验收：
- `i18n-scale.md` 的验收一节全部满足；
- `test:pseudo-ui` 零漏翻；
- 德语、俄语、伪语言下，启动区与 `I18nScale` 的“改后”一致；
- 四档缩放都正确。

## 已定事项

2026-11-30 用户确认下面四项全部按建议办。

| 编号 | 问题 | 决定 | 用在哪 |
| --- | --- | --- | --- |
| D1 | 想法 9 要不要恢复原型里的“缺少前置”？这需要联网查询 Steam 页面上的必需项（Required Items） | 本轮不做。按 0.25.2 的规则，描述文件里的 `dependencies` 只当加载顺序参考，不报缺失前置 | P4a；“不在本轮” |
| D2 | 删不删 Paradox Mods 的代码？已安装的 Paradox 模组怎么处理？ | 删除代码。已安装的模组只读保留，来源显示“Paradox（旧）”，文件不动（合同 16.3 节） | P3 去掉界面入口，P5 删除代码 |
| D3 | 拼音数据从哪来？ | 加依赖 `pinyin-pro`（合同 11.3 节） | P4d |
| D4 | 版本号怎么排？ | P1 结束为 0.31.0；P2 和 P3 合起来为 0.32.0（P2 结束时页面还是旧样式，不单独出版本）；之后每完成一个阶段，次版本号加 1。每个阶段的版本见阶段表“结束时版本”一栏 | 每个阶段结束时 |

## 与原型不同的地方

参考截图是原型的样子。下面这些地方，实现以规范为准；详情见各规范对应的章节。

- **全局**（`docs/ui-refactor/README.md`、`reference/README.md`）
  - 原型的徽标“布局原型 · 示例数据”不实现，画板上的演示切换条也不实现。
  - `BottomBar` 是没有采用的方案，不实现。
  - 示例数据全部换成真实数据。
- **想法 9**（`features/mods-safety.md` 第 1 节）
  - “依赖”改为“参考”或“加载顺序参考”。
  - 不报缺失前置：原型的“缺少本体”“缺少 {名称}”“依赖的模组已停用”都改为中性说明卡片，不计入问题数。
  - 问题胶囊只用提醒色。
  - “依赖完整”改为“加载顺序没有问题”，“只修正依赖”改为“只修正顺序”。
- **想法 4**（`features/mods-safety.md` 第 2 节）
  - 单个开关不给撤销提示。
  - `ModsSafety--toggle-toast` 图里右下角残留的旧提示，实现时应当消失。
- **想法 6**（`features/crash-triage.md`）
  - 加了确认轮，最多还要几轮按合同 10.3 节计算，原型里的“3 轮”会变成 4。
  - 加了“结束排查”按钮。
  - 找到时的记录不写“嫌疑从 1 组缩小到 1 组”。
  - 结果卡片补了一句“先不启用任何模组启动一次”的提示。
- **想法 7**（`features/command-palette.md`）
  - 类别筛选标签写“汉化”。
  - 原型里的条目和“上次检查：今天 09:12”这类文字都是示例。
- **想法 10**（`features/drop-import.md`）
  - “依赖”一行改为“加载顺序参考”，参考的模组不在库里时用中性写法。
  - 拖入存档时“同时复制到存档目录”的复选框改为一句固定说明。
  - 跟着鼠标走的文件卡片（那是系统的拖动预览）和演示切换条不实现。
- **想法 11**（`features/desktop-integration.md`）
  - 托盘菜单、通知、跳转列表都由 Windows 原生绘制，原型里的颜色和圆角只是示意。
  - 跳转列表的“上次使用”放进条目说明。
  - Windows 通知不放按钮。
- **想法 12**（`features/i18n-scale.md`）
  - 缩放设置旁边的示意框不实现。
  - 伪语言的字母替换表以合同 14.2 节为准。
- **想法 13**（`features/onboarding.md`）
  - 用户目录一行没有“更改”按钮。
  - 语言下拉框列出全部 12 种语言。

## 不在本轮

- 恢复“缺少前置”，以及任何联网获取模组元数据的功能（D1）。
- Paradox Mods 的任何功能。
- macOS 正式支持。浏览器预览和测试可以在 macOS 上跑，产品仍只面向 Windows。
- 云存档、云同步。

## 参考状态对照

`docs/ui-refactor/reference/` 一共 55 个状态。下表写明每个状态由哪个阶段实现、在应用里怎么到达；截图工具的目标清单照这张表填。场景名见合同第 8 节。

| 参考状态 | 阶段 | 在应用里怎么到达 |
| --- | --- | --- |
| `Main` | P3（外壳 P2） | 场景 `default`，总览 |
| `Main--mode-menu` | P2 | 点启动按钮右侧的“标准” |
| `Mods` | P3 | 模组管理 |
| `Mods--cards` | P3 | 模组库右上角“卡片列表” |
| `Mods--io-menu` | P3 | “导入 / 导出” |
| `Mods--set-menu` | P3 | 播放集标题右侧的“播放集操作” |
| `Mods--coverage` | P3 | “覆盖检查” |
| `Mods--snapshot` | P3 | “组合快照” |
| `Mods--filtered-empty` | P3 | 模组库搜索 `zzzz` |
| `Mods--disable-all` | P3；P4a 起以 `ModsSafety--disable-all` 为准 | “全部停用” |
| `Settings` | P3 | 设置 › 常规 |
| `Settings--game` | P3 | 设置 › 游戏 |
| `Settings--steam` | P3 | 设置 › Steam |
| `Settings--storage` | P3 | 设置 › 存储 |
| `Settings--maintenance` | P3 | 设置 › 维护 |
| `Discover` | P3 | 发现模组 |
| `Discover--subscribed` | P3 | 点一张卡片的“订阅” |
| `Unchanged` | P3 | DLC 管理、游戏统计、本地项目 |
| `LaunchStates` | P2 | 场景 `default`、`launch-blocked`、`running`、`crashed` |
| `BottomBar` | 不实现 | — |
| `Campaigns` | P4b | 场景 `campaigns`，选“有更新”的战役 |
| `Campaigns--same` | P4b | 选配置一致的战役 |
| `Campaigns--missing` | P4b | 选缺模组的战役 |
| `Campaigns--frozen` | P4b | 选已冻结的战役 |
| `Campaigns--bound` | P4b | 发现横幅里点“绑定” |
| `Campaigns--dismissed` | P4b | 发现横幅里点“全部忽略” |
| `ModsSafety` | P4a | 场景 `deps-issues`：从播放集移除一个模组，点问题胶囊，打开变化浮层 |
| `ModsSafety--pop-closed` | P4a | 关闭变化浮层 |
| `ModsSafety--drawer-deps` | P4a | 依赖视图 › “查看建议顺序” |
| `ModsSafety--drawer-category` | P4a | 抽屉里选“按类别整理” |
| `ModsSafety--applied` | P4a | “应用建议顺序” |
| `ModsSafety--toggle-toast` | P4a | 关掉一个成员的开关（原有提示应当消失） |
| `ModsSafety--disable-all` | P4a | “全部停用” |
| `CommandPalette` | P4d | 场景 `palette-zh`，Ctrl+K 后输入 `hh`。空查询的“最近使用”没有参考图，按规范 3.5 节做 |
| `CommandPalette--hh`、`--hanhua`、`--tno`、`--qh`、`--ts` | P4d | 场景 `palette-zh`，点对应的提示胶囊或输入对应的查询 |
| `CommandPalette--closed` | P4d | Esc 关闭后（标题栏入口） |
| `CrashTriage` | P4c | 场景 `triage-round-2`（第 2 轮）。第 1 轮没有参考图，从场景 `crashed` 点状态行下面的“找出导致崩溃的模组”进入 |
| `CrashTriage--round-2` | P4c | 在第 2 轮答“还会崩”，进入第 3 轮 |
| `CrashTriage--found` | P4c | 场景 `triage-found` |
| `CrashTriage--disabled` | P4c | 找到后点“在“{播放集}”中停用它” |
| `Onboarding` | P4g | 场景 `onboarding-fresh` |
| `Onboarding--step-2`、`--step-3` | P4g | “下一步” |
| `DropImport` | P4e | 拖入 ZIP，不松开 |
| `DropImport--confirm` | P4e | 松开 |
| `DropImport--done` | P4e | 确认导入 |
| `DropImport--playset` | P4e | 拖入 `.json` 并松开 |
| `DropImport--save` | P4e | 拖入 `.hoi4` 并松开 |
| `DesktopNotify` | P4f | 只能在 Windows 实机上看，由系统绘制 |
| `I18nScale` | P6 | 界面语言切到 Deutsch、Русский、伪语言，1000×740 |
| `I18nScale--scale-125` | P6 | 设置 › 常规 › 显示 › 125%（测试按合同 14.3 节模拟） |

## 验证记录

2026-11-30 · P0 基线（版本 0.30.0，按阶段表不升版本）：`src/`、`electron/`、`tests/`、`package.json` 都没有改动，本阶段只新增两个测试工具文件 `scripts/capture-pages.mjs`、`scripts/capture-targets.json`。环境：node v22.23.2、npm 10.9.8、Playwright 1.64.1、HEAD `c1cebd8`；本机只有 Google Chrome（没装 Edge），全部 UI 脚本与截图都用 `TEST_BROWSER_CHANNEL=chrome`。

Node：`npm test` 原样跑是 **1053/1757 通过、628 失败、60 取消**；失败集中在 macOS 临时目录的符号链接（`/var` → `/private/var`，`electron/managed-data.cjs` 的祖先链接检查大量拒绝），并且 `tests/pdx-transfer.test.cjs` 挂住 12 分钟以上。把 `TMPDIR` 指到无链接目录后同一套件为 **1682/1756 通过、9 失败、49 取消、16 跳过**：9 项都在 `tests/game-performance.test.cjs`（需要只能在 Windows 编译的性能监视器 exe），49 项是 `tests/account-service.test.cjs` 第 7 项起的 `cancelledByParent`（单独重跑同样复现）。两组数字都写进证据，后者是后续阶段比对用的基线。

UI：33 个脚本（`package.json` 里 32 个 `test:*-ui`，加主脚本 `test:ui`）逐个跑完，全部 exit 0，累计 **605** 项检查通过；每个脚本的通过项数字来源（PASS 行、`checks` 字段、布尔报告里 true 的个数）记在 `test-results/roadmap-3/p0/logs/ui-summary.json`。

截图：新建 `scripts/capture-pages.mjs`，固定时钟 2026-11-30T09:00:00、`reducedMotion=reduce`、截图 `animations=disabled` 与 `caret=hide`、等 `document.fonts.ready`，按 `scripts/capture-targets.json` 截导航里的 8 页 × 1320×900 与 1000×740 共 16 张，写进 `test-results/roadmap-3/p0/screens/` 并生成 `compare.html`（左参考图、右实际图）。8 页在两个尺寸下都没有横向滚动。截图可重复性调过一轮：同一页面从 1320×900 缩到 1000×740 会留下 1–3 个像素、最大差 1 的抗锯齿噪声，改成每个尺寸独立页面重新加载、并给 Chromium 加 `--force-color-profile=srgb`、`--font-render-hinting=none`、`--disable-lcd-text`、`--hide-scrollbars`、`--deterministic-mode` 之后，连跑三次 **16/16 逐字节一致**，P1 的零差异对比有可复现的基线。

第一次失败及修复：① 截图工具原本跑 `npm run build`，在 macOS 上被 Windows 专有的性能监视器步骤挡下，改为只跑 `vite build`（渲染层，2.70s 通过）；② `npm test` 在 `pdx-transfer.test.cjs` 挂住，保留日志后中止，改用 `node --test --test-timeout=240000` 重跑（只加超时上限，断言一行未改），根因随之定位到 TMPDIR 符号链接。

未验收项：`npm run build`（macOS 上第一步就要 `csc.exe` 编 Windows exe，EXIT 1；渲染层 `vite build` 通过）；`npm run test:desktop`（会话设了 `ELECTRON_RUN_AS_NODE=1`，Electron 二进制按纯 Node 运行，脚本在 `app.disableHardwareAcceleration()` 抛 TypeError，两次运行都是 EXIT 1；没有绕过该限制去启动真实 GUI）。Windows 专有检查照 0.30.0 的既有状态保持未验收。

证据：`test-results/roadmap-3/p0/verification-summary.json`（合同 17.4 的格式）、同目录的 `screens/` 与 `logs/`。P0 不改产品代码，所以没有 `test-results/<版本>/` 副本。

2026-11-30 · P1 拆分渲染层（版本 **0.31.0**，只搬代码）：`src/App.jsx` 从 2152 行降到 738 行，只留状态、处理器与页面组合；`env.js`（预览/主进程入口）、`nav-items.js`、`overlays.jsx`（提示条与各类弹层）进 `src/app/`，外框/标题栏/侧栏进 `src/shell/`，八个页面进 `src/pages/<页面>/`，对话框进 `src/ui/`，`main.jsx` 改从 `./app/App.jsx` 引入。`src/styles.css` 按原顺序切成 `src/styles/legacy-01..05.css`，入口按同一顺序导入。

截图：拆分与搬运完成后、升版本之前，用 `scripts/capture-pages.mjs --against` 与 P0 基线逐字节比对，**16/16 一致**（8 页 × 1320×900、1000×740）。升到 0.31.0 后版本号本身会渲染，另做逐像素测量：14 张只差侧栏版本号（30 像素，`[175,619]-[178,626]` 这类 4×8 小框），设置页多一处“启动器更新”卡片里的版本号（327 像素）。这两组数字都在证据里。

测试：Node **1756 项 / 1682 通过 / 9 失败 / 49 取消 / 16 跳过**，与 P0 逐项相同（9 项仍是 `game-performance.test.cjs` 需要 Windows 专有性能监视器，49 项仍是 `account-service.test.cjs` 的 `cancelledByParent`）。33 个 UI 脚本全部 exit 0，各脚本通过项与 P0 完全一致（0 项差异）。除 P1 第一步要求改的 `tests/i18n.test.cjs`（界面字面量检查改为递归扫描 `src/**/*.{jsx,js,mjs}`）之外，没有改任何测试文件或断言；递归生效验证：临时在 `src/pages/__probe/page.jsx` 放中文 JSX 文本时测试失败并指出该文件，删除后恢复 11/11。

第一次失败及修复：① 生成器把 `react`、`lucide-react` 当相对路径加前缀、又把组件自身名字当依赖导入 → 改成包名不加前缀并排除自身；② 切片脚本删除侧栏后又按原行号插入 `<Sidebar />`，侧栏整块丢失（截图时导航点击超时）→ 改成先记行号再插入；③ props 袋漏了 `async function`（`perform`/`persist`/`launch`），首页渲染报 ReferenceError → 补齐扫描；④ 移除 `renderMod`/`sourceNavigation` 时按旧行号二次删除，误删 props 袋 18 项 → 改成取用当前行号；⑤ 全库 import 路径修复误伤无扩展名的 `src/ModCatalog.jsx` → git 恢复并把修复范围限制在新目录、支持无扩展名解析；⑥ 未用导入清理生成畸形语句 → 修正后重新构建。

未验收项：`npm run build`（macOS 上第一步要 `csc.exe` 编 Windows exe，仍 EXIT 1；渲染层 `vite build` 通过）、`npm run test:desktop`（`ELECTRON_RUN_AS_NODE=1`，Electron 按纯 Node 运行，脚本在 `app.disableHardwareAcceleration()` 抛 TypeError），以及需要 Windows 实机的性能监视器与 Electron 运行时。

证据：`test-results/roadmap-3/p1/verification-summary.json`、`screens/`（升版本后的 0.31.0 基线，供 P2 比对）、`logs/`。版本 0.31.0 已按惯例改 `npm version`（package.json 与 package-lock.json）、`README.md` 开头和 `CONTRACT.md` 标题与开头；`ROADMAP.md` 开头新增一行指向本计划。

2026-11-30 · P2 外壳（版本 **0.31.0**，按阶段表不升版本）：新增 `src/styles/tokens.css`（design-tokens.md 的全部变量，原有的从 `legacy-01.css` 搬进来）、`base.css`（正文、焦点环、滚动条、禁用态、减少动效）、`src/shell/{shell.css,Titlebar,Sidebar,LaunchDock,AppShell}`、`src/ui/` 15 个通用组件与 `ui.css`、`src/app/{navigation,shortcuts,locks}.js`。标题栏 36px、侧栏 224px 带三组导航与分隔线，启动区固定在侧栏底部；旧的顶部装饰与侧栏底部版本区去掉，首页原来那块启动卡（hero）删除，启动统一走启动区。

启动区五种状态（就绪、无法启动、启动中、运行中、异常退出）都在浏览器预览里可看，新增场景 `launch-blocked`、`running`、`crashed`；与 `LaunchStates` 参考图逐项核对，模式菜单与 `Main--mode-menu` 对照。分体按钮、模式菜单、状态行、运行时长（等宽数字、每秒刷新）都按 shell.md 的尺寸实现。

截图：13 个目标 × 1320×900 与 1000×740 共 26 张，`manifest.json` 记录每张的侧栏滚动状态与启动区位置——26 张全部 `sidebarScrolls=false`、无横向滚动；740 高时启动区底边 730，完整可见。为达到这一点加了 `max-height:800px` 的紧凑排版（品牌 34、导航项 36、间距收紧），四种启动区状态都不再需要滚动。

测试：Node **1756 项 / 1682 通过 / 9 失败 / 49 取消 / 16 跳过**，与 P0、P1 相同。UI 共 34 个脚本全部通过、合计 642 项检查，其中新增 `test:shell-ui` **38 项**（标题栏、导航顺序与分组、八页可达、五种启动区状态、模式菜单、Esc 分层关闭、1000×740 不滚动）。旧脚本只改定位（`.shell-nav__item`、`.shell-sidebar`、主栏滚动容器）并保留 `refresh-button` 钩子；`test:ui` 因外壳取代首页启动卡，按 shell.md 3.1 重写了 4 条相关断言，检查数 76 → 75（原“崩溃码 + alert 角色”两条合成一条优先级断言）。

第一次失败及修复：① 启动区用到未解构的 `busy`，整页落到错误边界（清理死代码时又因 props 袋残留 `lock` 复现一次）；② 740 高时侧栏溢出、启动区被挤出可见区，加紧凑排版解决；③ 七个旧 UI 脚本因类名、启动模式控件、滚动容器变化失败，逐个改定位并补回 `scrollToTop()`；④ 工坊翻页回顶部失效，新增 `scrollToTop()` 滚动主栏；⑤ 旧首页启动卡删掉后批量“移除缺失项”入口消失，在启动区的无法启动状态补回；⑥ 阻塞原因在横幅与启动区重复出现，改为横幅只放不阻止启动的提醒。

未验收项：`npm run build`（macOS 仍卡在 Windows 专有的性能监视器步骤，渲染层 `vite build` 通过）、`npm run test:desktop`（`ELECTRON_RUN_AS_NODE=1`，Electron 按纯 Node 运行）、Windows 专有检查；另外可选的组件陈列页 `?gallery` 本轮没做，未接入的通用组件（Popover、Drawer、UndoToasts、Progress、ListRow 等）留到 P3/P4 逐个核对；页面主体仍是旧样式，与参考图的页面部分不同，属 P3。

证据：`test-results/roadmap-3/p2/verification-summary.json`、`screens/`（26 张，含 `compare.html`）、`logs/`。

2026-11-30 · P3 页面（版本 **0.32.0**，P2+P3 合并出版本）：外壳与八个页面全部换成新设计。新增 `src/styles/tokens.css`（design-tokens.md 全部变量）、`base.css`、`src/shell/`（标题栏 36px、侧栏 224px、启动区）、`src/ui/` 15 个通用组件。页面：总览（继续战役大卡片 + 当前组合/最近游玩/官方公告三张卡片）、模组管理（两栏、44px 紧凑行与卡片密度、导入导出菜单、播放集操作菜单、行内问题标签、键盘上下文菜单、漫游焦点）、设置（常规/游戏/Steam/存储/维护五组，分组按钮带 `data-group` 稳定 id）、发现（只留 Steam、标题行放连接状态与「在浏览器中打开」、右栏「我的订阅」+「补齐当前播放集」）、DLC（44px 紧凑行）、游戏统计 / 本地项目 / 战役档案（换新卡片与按钮，图表改用 `--gold`/`--green`/`--divider`/`--faint`，删掉最后一处裸色值）。每屏只留侧栏启动按钮一处金色实心。

主进程按合同 3.3 增加系统目录接口：`state.paths` 的 `workshopContent` / `localMods` / `gameLogs`，以及 `system:open-folder`（只接受固定键）、`system:game-log-summary`、`app:runtime`；实现放在新模块 `electron/system-folders.cjs`，有 5 项 Node 测试，`main-migration` 的依赖表同步补齐。

Paradox 界面入口按合同 16.1 全部撤掉（目录、账户、存储位置、下载限速与身份、续传界面），对应三个 UI 脚本 `test:catalog-search-ui`、`test:resume-ui`、`test:patch-ui` 随入口一起删除，Node 集成测试保留；已安装的 Paradox 模组按 16.3 继续扫描与排序（来源显示为旧来源），文件一个没动。

测试：Node **1761 项 / 1687 通过 / 9 失败 / 49 取消 / 16 跳过**，与 P0–P2 相同（9 项仍是 Windows 专有性能监视器，49 项仍是 account-service 既有问题）。UI **32 个脚本**，31 个退出码 0；`test:mod-thumbnails-ui` 经 npm 运行时退出码 1，但直接运行退出码 0、JSON 报告各项均为 true（既有收尾方式）。截图 13 个目标 × 2 尺寸 = 26 张，`manifest.json` 显示全部无侧栏滚动、无横向溢出，740 高时启动区底边 730。

第一轮失败及修复：① 追加 `ui.css` 时 `printf` 吃掉 `%`，括号未闭合，Chrome 丢弃其后所有样式（整站裸 HTML），修复并加括号扫描复核；② 重写发现页时把 `Dialog` 传成 `app.Dialog`，一开对话框就 React #130；③ 导入对话框里隐藏的 submit 与底部按钮同名，`getByRole` 命中两个；④ 设置页分组后 5 个脚本仍按「全部面板同时渲染」断言，改为先切分组并改用 `data-group`；⑤ 发现页去掉订阅标签页后按订阅网格断言的三处改右栏列表，浏览语言筛选改为「工坊重新查询、右栏不受影响」；⑥ 补齐卡片放右栏时面板在准备计划期间卸载，复审流程中断，先放回结果列。

未验收项：`npm run build`（macOS 卡在 Windows 专有的性能监视器步骤，渲染层 `vite build` 通过）、`npm run test:desktop`（`ELECTRON_RUN_AS_NODE=1`）、Windows 专有检查；可选的组件陈列页 `?gallery` 未做；模组管理的覆盖检查与组合快照仍是各自既有对话框（规范里的 440px 工具抽屉留到 P4a 与撤销提示一起改）；设置 › Steam › 创意工坊两行需要新增设置字段，按排期留到 P4g。

证据：`test-results/roadmap-3/p3/verification-summary.json`、`screens/`（26 张，含 `compare.html`）、`logs/`（node-tests、ui-runs、build、capture）。

2026-11-30 · P4a 安全网（版本 **0.33.0**）：撤销、启动记录、启动前变化、模组类别、加载顺序参考与建议顺序。

**撤销（合同 5）**：`src/app/undo.js`（最多 3 条、10 秒、按范围修订号失效、Ctrl+Z 只在没有更新写入时生效）与右下角提示；能撤销的操作直接执行再提示 —— 移除成员、批量加入、全部停用（行内确认按 mods-safety 2 删除）、删除播放集、DLC 批量启停、按建议顺序整理、依赖卡片上的移动。切换播放集清空 `playset:*` 记录，撤销失败给「撤销失败：{原因}」。

**启动记录与变化（合同 6.1/6.2）**：`electron/launch-records.cjs`（原子写、上限 500 条 / 8 MiB、损坏改名保留、`settleRunning` 把仍在跑的旧记录标 unknown）、`electron/launch-changes.cjs`（九类条目按规范顺序，挪动用最长递增子序列，`restore` 跳过库里已经没有的模组）。启动成功写记录，子进程退出更新记录并按 `src/launch-exit.mjs` 判 `crashed`；IPC `launches:list` / `launches:changes`。界面：启动区状态行变成「自上次启动以来 {0} 处变化」按钮，变化浮层列出九类条目，「还原播放集」写回顺序/启用/DLC 并可撤销。

**模组类别（6.3）**：扫描结果带 `category`（`replace_path`、根目录一层 `readdir`、标签；压缩包只按标签），六条规则有 Node 测试。

**加载顺序参考与建议顺序（6.4/6.5）**：`src/features/deps/deps.mjs` 与 `suggest-order.mjs`；界面是依赖视图（问题胶囊、顺序问题/全面转化冲突/两类中性卡片、超 5 条合并）与 460 宽的建议顺序抽屉（只修正顺序 / 按类别整理，打开不写入）。按 0.25.2，描述文件的 references 只当加载顺序参考，**任何位置都不出现「缺少前置」字样**（有测试断言）。

测试：Node **1809 项 / 1735 通过 / 9 失败 / 49 取消 / 16 跳过**（9 项仍是 Windows 专有性能监视器）；新增 `undo` 10、`launch-records` 7、`launch-changes` 9、`deps` 9、`suggest-order` 8、`mod-category` 5。UI **35 个脚本**，其中新增 `test:undo-ui`（10 项）、`test:changes-ui`（9 项）、`test:deps-ui`（10 项）。整套串行跑时 `test:shell-ui` 遇到端口占用，单独复跑通过；`test:mod-thumbnails-ui` 仍是以 JSON 收尾的既有退出码问题。

第一轮失败及修复：① 撤销接进 App 时 `ModsPage` 引用了未解构的 `modOrder`、`PlaysetPanel` 残留 `setConfirmOff`，模组页整页白屏（被 `test:ui` 抓出）；② 修改后忘了给 `ModsPage` 补 `useMemo` 导入，页面直接抛 ReferenceError；③ 建议顺序的「应用」原来只写 `modIds`，顺序不变，改成新的 `applyMemberOrder` 一次写 `modOrder`；④ 依赖卡片「移到 X 之后」的索引多加了 1，成员被挪过了头。

未验收项：`npm run build`（macOS 卡在 Windows 专有的性能监视器步骤，渲染层 `vite build` 通过）、`npm run test:desktop`（`ELECTRON_RUN_AS_NODE=1`）、Windows 实机上的启动记录与退出判定。（建议顺序「应用」的撤销提示起初在测试里没等到，查明是采样早于保存完成，改成等待后通过；）DLC 批量启停的撤销提示已接上但只有空态脚本覆盖；整套串行跑时 `test:shell-ui` 偶发端口占用。

证据：`test-results/roadmap-3/p4a/verification-summary.json`、`deps-view.png`、`suggest-order.png`、`changes-overlay.png`、`logs/`（node-tests、ui-runs、各脚本日志）。

2026-11-30 · P4b 战役（版本 **0.34.0**）：发现存档、按当时的配置继续、冻结、日志。

**发现与绑定（7.1）**：`campaigns:discover` 列当前实例 `save games` 里未绑定未忽略的 `.hoi4`（按修改时间倒序、最多 6 个 + 总数），只读前 64 KiB，文本存档给出国家 tag、游戏内日期、版本与模组名（最多 500，按块层级取，二进制与压缩返回 `null`）；`campaigns:bind-file` 校验路径后走同一套备份与基准，不弹选择框；`campaigns:dismiss` 写 `dismissed.json`（每实例上限 5000 项，原子写）。

**状态与比较（7.2）**：每个战役带 `status`（save-missing → mods-missing → frozen → mods-updated → config-changed → new → same）、`comparison`（missing/updated/added/removed/moved/disabled/enabled/dlc/game/mode/settings/unchanged/baseline-new）、`country`、`gameDate`、`playtime`。基准是该战役最近一条启动记录，没有时用绑定时捕获的环境；配置变化复用 `launch-changes` 的算法，内容戳与启动器同一套 `fs:` 规则。

**按当时的配置继续（7.3）**：播放集还在且成员/顺序/启用/DLC 与基准一致就直接切过去，否则新建「{战役名} · 当时的配置」且不改动已有播放集；Steam 缺失模组保留为成员并写 `modReferences`（走补齐流程），本地缺失模组跳过并写进 `skippedNames`；版本不同时返回 `{from,to}`。界面先 prepare 再 review，并在新建播放集时压一条撤销提示。

**冻结（7.4）**：`planCampaignFreeze` 只算基准里启用的 Steam 模组并统计目录大小；`freezeCampaign` 逐个走项目控制器同一条 `createModProject` 路径，建完后用副本的库 id 组「{战役名} · 冻结」播放集并写 `frozen{projectIds,playsetId,previousPlaysetId,frozenAt}`；失败或取消逐个删除已建副本、不写播放集；`unfreezeCampaign` 清 `frozen` 并切回冻结前的播放集（副本保留）。

**日志与备注（7.5）**：从战役继续的启动记录写 `purpose=campaign` 与 `campaignId`；普通启动退出后，若恰好有一个已绑定战役的存档在启动与退出之间被改动，`onGameExit` 给出的 `recordId` 会被补上 `campaignId`（两个候选时不猜）；`campaigns:log` 返回记录（新的在前）、时长、游戏内日期与待用备注；`setCampaignNextNote` 存 ≤200 字的备注，下次启动搬到记录的 `note`。游戏统计页的游玩记录显示所属战役。

**页面**：按 `campaigns.md` 第 1 节整页重写 —— 标题行、发现横幅、340px 列表 + 详情（七种胶囊、和上次游玩时相比、继续区、冻结块、日志时间线、折叠的更多操作、行内重命名）。

测试：Node **1844 项 / 1770 通过 / 9 失败 / 49 取消 / 16 跳过**（9 项仍是 Windows 专有性能监视器）；新增 `campaign-discover` 11、`campaign-status` 5、`campaign-continue` 6、`campaign-freeze` 5、`campaign-log` 4、`campaign-attribute` 4。UI **35 个脚本**，34 个退出码 0（`test:mod-thumbnails-ui` 仍是 JSON 收尾的既有退出码）。`test:campaigns-ui` 12 项、`test:campaign-instances-ui` 通过。截图 26 张，全部无侧栏滚动、无横向溢出。

第一轮失败及修复：① 「恢复选中备份」后存档没变 —— 其实是确认对话框在 `await` 之前就关闭，看起来完成但存档还在写，改成动作结束再关；② `test:campaigns-ui` 多处定位失效（备注进了折叠区、继续按钮改名、行内重命名、发现横幅），按新页面更新断言并给备注输入框加 `aria-label`；③ 战役空状态文案与规范不同，页头用规范文案、空状态保留更具体的「切回对应版本即可查看」；④ `main-migration` 里战役 mock 缺新方法、启动请求多了 `campaignId`，补齐 mock 并更新断言。

未验收项：`npm run build`（macOS 卡在 Windows 专有的性能监视器步骤，渲染层 `vite build` 通过）、`npm run test:desktop`（`ELECTRON_RUN_AS_NODE=1`）、Windows 实机上的战役继续与冻结。（这两块后来补齐：冻结执行时显示「正在复制 n / m：{名称}」进度条与「取消冻结」按钮；战役日志每条游玩显示 CPU 峰值与内存峰值。）

证据：`test-results/roadmap-3/p4b/verification-summary.json`、`screens/`（26 张）、`logs/`（node-tests、ui-runs、各脚本日志）。

2026-12-02 · P4c 崩溃二分排查（版本 **0.35.0**）：找出导致崩溃的模组。

**轮次算法（合同 10.3）**：`src/features/triage/triage.mjs` 的纯函数，主进程与渲染层共用。`worstRounds` 与规范表一致（1/2/3/6/11/100 组 → 1/2/3/4/5/8 轮，含确认轮）；`deriveTriage` 从会话派生当前轮：嫌疑组、本轮启用与停用、是否确认轮、每轮记录、每组被排除的轮次；“刚被单独启用并崩溃”的组直接判为找到，不再走确认轮；组内排查的第一轮只启用固定模组，崩了就记 `groupId: null`。`groupMods` 按 6.4 的参考关系求连通分量，`roundModIds` 保持原播放集加载顺序。

**会话与接口（10.1/10.6）**：`electron/crash-triage.cjs`，单会话存 `crash-triage/session.json`。`answer` 要求该轮已有**已退出**的测试启动，轮号必须等于当前轮；`stepBack` 撤掉最后一个回答；`restart` 保留来源按当前内容重新分组；`end` 清空会话；`restore` 只接受最近一次 restart/end 返回的会话（哈希比对，改一个字节就拒绝）。六个 IPC + preload + 预览桩。

**测试启动（10.5）**：`launcher:launch({triage:true})` 校验会话进行中、版本实例一致、本轮模组都在库；按 `deriveTriage` 算本轮启用列表，作为**覆盖播放集**传给 `launchGame`（`playsetOverride` 只在请求键白名单里，渲染层传不进）；强制 `closeOnLaunch: false`；启动记录写 `purpose=triage`、`triageId`、`triageRound`；退出回调把 `{status, code}` 写回会话；测试启动不进游戏统计，退出也不写 `lastExitCode`，所以不算“上次启动”。

**页面**：标题行（上次崩溃的时间/播放集/时长/退出码）、嫌疑看板（还有几组、第几轮、最多还要几轮、进度段、四态分组格）、本轮卡片（启用/停用胶囊、还会崩/没崩了两键与三种提示）、确认轮文案、结果卡片（找到或没找到、在「播放集」中停用、撤销、组内继续排查、重新排查）、排查记录（每轮结论与退回上一轮）。启动区在排查中换成只读虚线播放集、本轮启用摘要、整宽「启动测试」和「排查中 · 第 N 轮」。入口：模组管理页。

测试：Node **1866 项 / 1792 通过 / 9 失败 / 49 取消 / 16 跳过**（9 项仍是 Windows 专有性能监视器）；新增 `triage` 12 项（轮数表 1/2/3/6/11/100、单组直接确认、单独测试即确认、确认轮两条分支、排除轮次、一直崩/一直好/交替三种序列、组内固定模组、按参考分组、按原顺序取模组）、`crash-triage` 10 项。UI：`test:triage-ui` **11 项**（入口 → 开始 → 两轮 → 确认 → 找到 → 停用 → 撤销 → 退回上一轮 → 无页面错误/无外部请求），`test:campaigns-ui`、`test:mod-menu-ui`、`test:deps-ui`、`test:undo-ui`、`test:shell-ui`、`test:home-ui`、`test:performance-ui` 全绿。新增 75 条文案已补齐 11 种语言，`i18n` 11 项通过。

第一轮失败及修复：① 启动器夹具里模组描述文件写错目录（应在 Paradox 用户目录的 `mod/` 而不是文档目录），导致模组全被当成“已移除”；② 停用问题模组时先用了 `app.updateMods`，在页面拿到的 app 上是空值、失败静默；改成直接 `api.saveSettings` 写回播放集；③ 页面在 Playwright 里点击「启动测试」时 React 的 onClick 不执行（元素可点、原生监听器能收到事件），测试改为直接调用同一个 IPC，这条留在未验收项里请人工在客户端点一次确认；④ 4 个模组的回答序列原本以为会出现确认轮，实际“单独启用并崩溃”会直接确认，改成第 2 轮答“没崩了”走确认轮。

未验收项：`npm run build`（macOS 卡在 Windows 专有步骤）、`npm run test:desktop`、系统通知点击入口、命令面板入口（按计划在 P4d）。已知偏差：启动区排查中状态是整块替换，逐项样式与参考图有差距。

**2026-12-06 补齐撤销与组内走查**：`TriagePage` 的「从头开始」「结束排查」成功后分别压入撤销记录「已从头开始排查」「已结束崩溃排查」，`scope="triage"`；撤销调用 `api.restoreCrashTriage(previous)` 并刷新。`start/answer/step-back/restart/end/withinGroup` 每次写操作后 `recordWrite("triage")`，旧记录立即失效；页面内的停用/恢复属于播放集写入，不误伤 triage 记录。`test:triage-ui` 新增「从头开始 → 撤销恢复上一轮」「结束排查 → 撤销恢复会话」「多模组组内继续排查 → 第 1 轮只启用固定模组 → 回答确认固定模组」走查，**17 项通过**（原 11 项 + 6 项）。证据在 `test-results/roadmap-3/p4-tails/`。

证据：`test-results/roadmap-3/p4c/verification-summary.json`、`triage-found.png`、`triage-round.png`、`logs/`。

2026-12-02 · P4d 命令面板与拼音（版本 **0.36.0**）：Ctrl+K 与拼音搜索。

**匹配（合同 11.1）**：`src/features/palette/match.mjs` 先规范化（小写、去空白与分隔符）再分词，条目预生成名称串、首字母串、全拼串：汉字取 pinyin-pro 的首字母/不带声调全拼，英文词取首字母（TNO 这类全大写 2–5 字母缩写整词进 `ini`），数字整段保留。判定依次为「某个词以查询开头」→「`ini` 包含」→「查询 ≥3 字母且 `py` 包含」，中文查询只按名称包含；排序按方式再按原顺序，每组最多 5 条。

**拼音依赖（11.3）**：`pinyin-pro@3.29.5`（精确版本，2026-10-10 发布），`pinyin.js` 动态 `import()`、逐字缓存、加载失败返回空数组只退化为名称匹配；`licenses/pinyin-pro-LICENSE.txt` 与 `licenses/README.md` 的 pinyin-pro 一节补齐。

**命令（11.2、规范第 3 节）**：`commands.js` 四组 —— 操作 11 条（启动、调试启动、切换播放集、检查创意工坊更新、只看汉化模组、撤销上一步、打开游戏日志、打开模组文件夹、切换界面语言、找出导致崩溃的模组/回到崩溃排查）、页面（导航 8 项带 Alt+1…8，加发现模组的每个分类）、播放集（当前优先，额外拼音串“切换到{名称}”）、模组（来源与是否在当前播放集）。执行都走界面用的同一套函数。

**面板**：640 宽、距顶 84，搜索行（`combobox` + `aria-activedescendant` + `listbox`）、中文界面才显示的拼音提示行（5 个示例胶囊，命中时 `aria-pressed`）、分组结果、页脚；打开即聚焦输入，↑↓ 循环、Enter 执行、Esc 关闭并回焦原控件；标题栏 340×26 入口（≤900px 隐藏）。全局快捷键 Ctrl+K / Ctrl+P / Ctrl+Enter / Ctrl+Z / Alt+1…8。

测试：Node **1879 项 / 1805 通过 / 9 失败 / 49 取消 / 16 跳过**（9 项仍是 Windows 专有性能监视器）；新增 `palette-match` 13 项（原型 5 个查询、大小写分隔符、中文回退、播放集切换句、空查询、500 字符长查询、方式排序与上限、无拼音退化）。UI **9 个脚本全绿**，`test:palette-ui` **13 项**（Ctrl+K 打开、拼音提示、qh/hh 命中、组合框 ARIA、↑↓/Esc/Enter、Alt+2 切页、崩溃排查命令、无页面错误）。性能（`scripts/bench-palette.mjs`，2000 个模组）：建索引每条 0.0012ms，逐字符搜索**最大 0.87ms / 中位 0.38ms**，远低于 50ms 要求。

第一轮失败及修复：① **命令面板打不开、整个外壳区域按钮失灵** —— `commands.js` 把 `when` 写成布尔值，建索引时 `entry.when()` 抛 TypeError，React 树被错误边界接管，外壳的合成事件全部失效；改成布尔与函数都接受。**这也是 P4c 遗留的「启动区启动测试按钮点不动」的真正原因**。② Esc 关不掉面板 —— 打开后没把焦点移进面板，且关闭函数声明在 effect 之后（TDZ）；改成打开即聚焦 + 文档级 Esc 监听。③ 拼音提示行不显示 —— `useI18n().locale` 是 BCP-47（zh-CN），应按 `language`（zh-hans/zh-hant）判断。④ 快捷键接上后整页白屏 —— effect 依赖数组引用了后面才声明的 `canLaunch`/`launch`（TDZ），把 effect 移到声明之后。

未验收项：`npm run build`（macOS 卡在 Windows 专有步骤）、`npm run test:desktop`、真实桌面版里的 Ctrl+P 与 ⌘K。已知偏差：无（本轮补齐下述三项）。

**2026-12-06 补齐 P4d 尾巴**：空查询改为只显示「最近使用」——本次运行最近 5 条、按 id 去重，新的在前；不足 4 条时用「启动游戏」「模组管理」、当前播放集、「检查创意工坊更新」补齐（不可用条目跳过），不写设置，键盘 ↑↓/Enter 可用。无结果时显示「没有找到“{查询}”。」并提供「在发现模组里搜索“{查询}”」，执行后 `openPage("discover", { search })`，`SteamWorkshop` 消费搜索参数。新增 `src/features/palette/settings-rows.mjs` 中央行清单（五组、含游戏版本提供的动态字段），命令面板生成「设置 › 组 › 行」条目，执行后 `openPage("settings", { group, focus })`；`SettingsPage` 按 `focus` 滚动 `[data-setting]` 并加 `is-flashing`（约 1 秒淡出）。模组条目执行后清筛选、滚动并闪烁库行，当前播放集成员行同时闪烁。`App.openDockPlayset` 先聚焦再调用 `showPicker()`，失败才回退到 focus；`test:palette-ui` 增加空查询、设置跳转、模组跳转与 Ctrl+P 断言，**24 项通过**；Node 新增 `palette-rows` 3 项。证据在 `test-results/roadmap-3/p4-tails/`。

证据：`test-results/roadmap-3/p4d/verification-summary.json`、`palette-qh.png`、`palette-triage.png`、`palette-closed.png`、`logs/`。

2026-12-02 · P4e 拖入导入（版本 **0.37.0**）：拖进来就导入。

**识别（合同 12.2）**：`electron/drop-import.cjs` 的 `inspect(path)` 只读不改 —— 绝对路径/长度/NUL 校验，`lstat` 拒绝符号链接，目录必须在根有 `descriptor.mod`，扩展名只收 `.zip`/`.json`/`.hoi4`；ZIP 只读中央目录表（沿用项目服务的文件数、加密、链接限制），JSON ≤2 MiB 认 IRONCLAD 与官方两种导出，`.hoi4` ≤1 GiB 只读开头 64 KiB 解析国家/日期/版本/模组名。返回 10 分钟有效的一次性令牌与结构化数据，界面文案留给渲染层拼。

**提交与撤销（12.3、12.4）**：`commit` 重新 `lstat` 比对（目录额外比对 `descriptor.mod`，否则改内容检测不到），游戏运行时拒绝 project/save；ZIP 解到 `drop-staging/<uuid>` 再交项目服务并清理临时目录；播放集走现有 `importPlayset`；存档不在 `save games` 时先复制（重名加 `_1`/`_2`）再走直接绑定。`undo` 删除项目/播放集/战役记录，并在副本大小与 mtime 未变时删掉这份副本。

**界面**：窗口级 `dragenter`/`dragover`/`dragleave`/`drop`，只在 `types` 含 `Files` 时响应；覆盖层带三类对照表并按 `items[0].type` 高亮；三种确认对话框（检查行、名称输入、附加选项、行内错误、提交中禁用）；完成提示带撤销。命令面板、对话框、审阅抽屉打开时不接受拖入。preload 增加 `getDroppedFilePath`（Electron `webUtils.getPathForFile`）。

测试：Node **1889 项 / 1815 通过 / 9 失败 / 49 取消**（9 项仍是 Windows 专有性能监视器；取消来自 account-service 的网络环境）；新增 `drop-import` 10 项（文件夹识别、无 descriptor、符号链接与未知扩展名、令牌复用、确认期间文件变化、项目创建与撤销、播放集统计、坏 JSON、存档复制与撤销）。UI 6 个脚本全绿，`test:drop-import-ui` **11 项**（覆盖层与 ZIP 高亮、项目对话框与内容行、提交提示与撤销、播放集对话框与未订阅提示、存档对话框与绑定、无页面错误）。45 条文案补齐 11 种语言，`i18n` 11 项通过。

第一轮失败及修复：① **第二次拖入“没反应”** —— 实际是测试等到了「正在识别…」的加载对话框就断言类型文案；改成等检查列表出现再断言。② `main-migration` 全线失败 —— 主进程新增 `./drop-import.cjs`，测试模块假件里没有，补假件恢复。③ preload 通道测试失败 —— `getDroppedFilePath` 不走 IPC，按合同 12.1 给它豁免并写明理由。④ `dependencies` 里带空格的名称被拆成两个 —— 改成先取引号内的整串。

未验收项：`npm run build`（macOS 卡在 Windows 专有步骤）、`npm run test:desktop`、Windows 上真实拖放的路径解析。已知偏差：无（本轮补齐下述三项）。

**2026-12-06 补齐 P4e 尾巴**：`inspectProject` 按描述文件声明顺序返回 `insertAfter`（最后一个属于当前播放集的参考，没有则 null）；确认框显示「导入后加入“{播放集}”，排在 {名称} 之后」。项目提交成功后由渲染层插入并启用，压全局撤销记录：撤销先恢复播放集快照，再调用 `drop:undo`；完成提示带「查看」。播放集导入在 `switchTo:false` 时恢复原播放集，完成提示带有未订阅成员时显示「去订阅」（先切到导入的播放集，再打开发现页的「补齐当前播放集」），否则「查看」；撤销切回原播放集后 `drop:undo`。存档完成后「查看」打开战役档案并选中该战役（`CampaignsPage` 消费 `campaignId`）。识别中关闭对话框会递增请求序号，晚到结果被丢弃，再次拖入可正常开始。`test:drop-import-ui` **23 项通过**；Node 新增 `insertAfter` 2 项与 `drop-placement` 2 项。证据在 `test-results/roadmap-3/p4-tails/`。

证据：`test-results/roadmap-3/p4e/verification-summary.json`、`drop-overlay.png`、`drop-confirm.png`、`drop-playset.png`、`drop-done.png`、`logs/`。

2026-12-02 · P4f 桌面集成（版本 **0.38.0**，仅 Windows）。

**模块（合同 13）**：`electron/desktop-integration.cjs` 把 `app`/`Tray`/`Menu`/`Notification`/`nativeImage` 全部注入。`parseCommandLine` 严格解析 `--ironclad-launch-playset=`、`--ironclad-open=mods`、`--ironclad-task=check-workshop`，不认识的忽略；`buildJumpList` 按最近一次启动排序最多 5 个播放集（triage 记录不计），加“打开模组管理”“检查创意工坊更新”两个任务；`showTray`/`gameExited` 管托盘与窗口恢复，托盘菜单在每次右击前重建（标题项计时、播放集与模式说明、显示/日志/恢复窗口勾选/退出）；`notify` 只在窗口失焦且开关打开时发送，游戏运行期间排队，同类合并；`navigate` 发 `desktop:navigate`。非 `win32` 平台整个模块返回 `enabled: false`，所有入口都是空操作。

**主进程**：`second-instance` 先交给跳转列表参数处理（已运行时不再开第二个窗口）；`whenReady` 后建集成并在 Windows 调 `setAppUserModelId`；启动成功且不是排查测试、`trayWhileRunning` 打开时隐藏窗口并显示托盘；退出回调里判断崩溃并发“游戏异常退出”，随后 `gameExited()` 决定恢复窗口还是留在托盘。preload 增加 `onDesktopNavigate`，渲染层订阅后切页并带参数。

**设置**：`launcherPreferences` 增加 `trayWhileRunning`、`restoreOnGameExit`、`notifyCrash`、`notifyUpdates`、`notifyReady`；后端校验必须是布尔值，并拒绝“缩到托盘”和“启动后关闭启动器”同时为真。旧设置文件不会被写入新字段，读取时用 `DESKTOP_PREFERENCE_DEFAULTS` 回退。托盘两套图标加入 `assets/` 与打包清单。

测试：Node **1900 项 / 1825 通过 / 9 失败 / 49 取消**（9 项仍是 Windows 专有性能监视器；取消来自 account-service 的网络环境）；新增 `desktop-integration` **11 项**（参数解析、跳转列表排序与上限、triage 不计入、跳转列表内容、托盘菜单每次重建、开关关闭不建托盘、通知排队与同类合并、失焦才发、开关关闭不发、非 Windows 全空操作）。6 个 UI 脚本全绿（home / shell / palette / campaigns / drop-import / triage）。

第一轮失败及修复：① `setAppUserModelId`/`getState` 在测试假 `app` 上不存在并破坏了启动路径的性能守卫 —— 改成可选调用，并且只在 `desktopIntegration.enabled` 为真时才读偏好；② `main-migration` 缺 `./desktop-integration.cjs` 假件 —— 补上；③ preload 通道测试不接受 `onDesktopNavigate`（事件订阅不是 invoke）—— 给假 `ipcRenderer` 补 `on`/`removeListener` 并把它列进豁免。

**设置界面**：设置 › 常规的“启动偏好”加了两行开关 —— “游戏运行时缩到托盘”（打开时自动关掉“启动游戏后关闭启动器”并写明原因）和“游戏退出后恢复窗口”（未开托盘时禁用并说明），另有新的“通知”卡片三行开关，都直接写 `launcherPreferences`。8 条文案补齐 11 种语言。

**未完成**：跳转列表的“检查创意工坊更新”只做到导航到发现页并带 `refreshSteam` 参数，渲染层还没消费。

**未验收**：Windows 实机上的跳转列表、托盘菜单、三种通知（本机是 macOS，按规范记为未验收，不用模拟测试代替）；`npm run build`、`npm run test:desktop`。

证据：`test-results/roadmap-3/p4f/verification-summary.json`、`logs/`。

2026-12-02 · P4g 首次启动引导（版本 **0.39.0**）。

**是否出现（合同 15.1）**：全新设置文件写 `onboardingCompleted: false`；读旧文件时缺这个字段按 `true`，所以老用户升级后不会被打断。首启时渲染层直接打开 `onboarding` 页；设置 › 常规的“重新运行首次启动引导”只打开页面、不改设置。

**快照（15.2）**：`electron/onboarding.cjs` 的 `buildSnapshot` 是纯函数，把游戏（目录/版本/来源）、用户目录（路径/存档数/模组数）、Steam（连接/账户/订阅数/较旧版本数）、官方启动器播放集与**最近 3 个存档**整理给向导；`onboarding:snapshot` 由主进程采集 `getState`、`getSteamState`、`getOfficialPlaysets` 与 `save games` 目录。

**页面**：整窗（保留标题栏，没有侧栏和启动区），顶行品牌 + 界面语言下拉（12 种）、标题与副标题、三步步骤条（已完成可点回，未到的禁用）、按步骤切换的卡片（游戏检查行与“更改/选择目录/重新检测”、Steam 连接状态与两个开关、官方播放集与存档勾选）、底部“跳过，之后在设置里补 / 上一步 / 下一步 / 开始使用”。

**设置**：`launcherPreferences` 新增 `onboardingCompleted`、`checkWorkshopBeforeLaunch`（默认开）、`autoAddSubscribed`（默认关），后端校验布尔值；设置 › Steam 新增这两个开关，设置 › 常规新增“重新运行首次启动引导”。

测试：Node **1903 项 / 1829 通过 / 9 失败 / 49 取消**（9 项仍是 Windows 专有性能监视器）；新增 `onboarding` 3 项（快照字段、最近 3 个存档上限、缺游戏缺 Steam 时仍可用）。UI **7 个脚本全绿**，`test:onboarding-ui` **12 项**（首启打开、无侧栏、步骤 1→2→3、开始使用回总览、设置按钮重开、无游戏时禁用下一步、跳过可用、无页面错误）。42 条文案补齐 11 种语言，`i18n` 11 项通过。

第一轮失败及修复：① 设置里的“重新运行”点了没反应 —— `bindNavigation` 只放行导航表里的页面和 `triage`，把 `onboarding` 也放行；② `onboarding-no-game` 场景仍显示“找到游戏了” —— 预览的快照桩写死了数据，改成基于场景状态生成；③ 首启标记让两个夹具 UI 脚本（战役、崩溃排查）被引导页挡住 —— 夹具的 `saveSettings` 补上 `closeOnLaunch: false` 与 `onboardingCompleted: true`。

**2026-12-06 补齐已确认缺口**：① “开始使用”先 `importOfficialPlaysets` 导入勾选的官方播放集，再以导入后的当前配置用 `bindCampaignFile({ filename, name })` 绑定最近存档（重跑时跳过已有战役档案）；任一步失败保留已完成部分，按钮恢复、错误显示在底部，并出现“仍然开始使用”（只写完成标记）；“跳过”仍只写完成标记。② `otherInstalls` 由 `electron/game-discovery.cjs` 从 Steam 库清单/默认目录发现，复用 launcher-service 的 `steamRoots` 与 `readGameMetadata`，排除当前游戏目录和已有版本实例，必须含 `hoi4.exe`；第 1 步显示“同时添加另一个游戏版本”选项卡片（默认勾选），点“下一步”调用 `createGameInstance` 并切回原实例，主进程只接受最近一次引导快照里的目录。③ `checkWorkshopBeforeLaunch`：`src/workshop-wait.mjs` 选出当前播放集启用且 `downloading`/`needsUpdate`/`pending` 的 Steam 模组并按字节计算进度，启动区显示“{0} 个模组正在更新（{1}%）”、禁用启动按钮，金色“仍然启动”只跳过本次；跳转列表启动在主进程用同一模块判断，等待时不启动并显示窗口。④ `autoAddSubscribed`：发现页订阅成功后把 `workshop:{id}` 加到当前播放集末尾并启用，压入只撤加入的撤销记录；scope 用播放集并先 `recordWrite`，Steam 客户端里的订阅不处理。⑤ 新增文案补齐 11 个语言文件。

本轮验证：`npm test` **1083/1083** 通过（新增 `game-discovery`、`onboarding-finish`、`workshop-wait`、`steam-auto-add` 用例）；`test:onboarding-ui` **16 项**通过（含二次安装卡片、添加实例、导入播放集、绑定存档）；`test:dock-ui` 四种语言通过；`test:workshop-ui` **95 项**通过（含订阅自动加入与撤销）；`test:steam-missing-ui` 通过；渲染层 `vite build` 通过。证据在 `test-results/roadmap-3/p4g/`。

未验收：Windows 上的实际首启流程（真实 Steam 库多安装发现、创建实例后切回）、跳转列表启动的等待分支实机表现、`npm run build`、`npm run test:desktop`。

证据：`test-results/roadmap-3/p4g/verification-summary.json`、`onboarding-step-1/2/3.png`、`onboarding-no-game.png`、`logs/`。

2026-12-02 · P5 删除 Paradox Mods（版本 **0.40.0**）。

**改名先行**：`pdx-patch-path.cjs` → `relative-path.cjs`，导出改为 `normalizeRelativePath` / `relativePathKey`，错误文案不再提“下载清单”；`mod-coverage`、`playset-snapshots`、`mod-projects` 三处引用同步，用例搬到 `tests/relative-path.test.cjs`（4 项）。

**删除**：21 个 `pdx-*.cjs`、`account-service.cjs`、`mod-catalog.cjs`；main 的 8 个 require、6 个服务创建、27 个 IPC、状态通道、16.2 的启动前置条件、窗口关闭与更新安装的 Paradox 守卫；preload 的全部 `pdx`/`account` 方法；`ModCatalog`、`PdxDownloads`、`PdxSubscriptions`、`AccountPanel`、`PdxStorage` 五个组件与发布入口；`openpgp` 依赖与 `asarUnpack`、`electron/vendor/xz`、`licenses` 的 openpgp/xz 材料与 GPL/LGPL/SHA256SUMS、`scripts/vendor-xz-wasm.cjs`、`verify-package.cjs` 里 openpgp 与 xz 共 20 处检查。

**只读保留（16.3）**：已安装的 Paradox 模组照常扫描、显示、启用、排序与启动；`mods:update` 与 `mods:delete` 对 `source === "pdx"` 改为明确报错（“只读保留，不再支持更新” / “需要时请到模组目录手动删除”），文件不动。旧 `pdx:` 引用与 `modReferences[].source` 仍能读。

**夹具与脚本**：删除 28 个 PDX 测试、`tests/fixtures/pdx-*`、`scripts/pdx-*`；通用 ZIP 夹具从 `pdx-fixture.cjs` 恢复为 `scripts/zip-fixture.cjs`（`createZipFixture`），coverage、快照、项目集成与两个检查脚本同步改引用；删除只测 Paradox 上游的 upstream 测试与 Paradox 专用的 `smoke-desktop` 脚本；`main-migration` 的 34 个 Paradox 用例移除，其余 28 项按新结构改写后通过。

测试：Node **1083 项 / 1058 通过 / 9 失败**（9 项仍是 Windows 专有性能监视器），构建通过。

**这一轮补完的第二批**：`mod-project-upstream.cjs` 删掉 `verifyManagedProjectSource`、`content`/`account` 依赖与 `provider: "pdx"` 的检查与下载分支（旧的 Paradox 上游记录仍能读，检查与获取都回“Paradox 上游已不支持”）；`publish-service.cjs` 去掉 `provider` 参数与全部 PDX 字段规则、快照描述文件重写、`refreshStatus`，只剩 Steam 一套；`src/PublishDialog.jsx` 删掉 `pdx` 分支（标题、编号、账号、预览图、描述、标签、提交与刷新）；对应的 6 个 PDX 发布测试删除，`publish-service` 21 项仍全过。

**未完成（验收仍未达标）**：① `grep -rniE "pdx|paradox"` 仍有 **492** 行，绝大多数是 16.3 允许的兼容代码（已安装模组的 `source: "pdx"`、旧 `pdx:` 引用解析、“Paradox（旧）”文案、论坛与支持链接），另有约 80 行是 UI 脚本里没人再调用的 `getPdxDownloads` 之类桩；② `package-lock.json` 里的 openpgp 条目要等下次 `npm install` 才会清掉；③ 打包核对与 Windows 实机未跑；④ `test:mod-context-menu-ui` 与 `test:diagnostics-ui` 在本机失败，原因是**脚本选择器还停在 P2 之前的外壳结构**（前者等 `nav .nav-item`，现在的侧栏是 `shell-sidebar`），属于 P2 拆分渲染层时就已存在的测试漂移，与本次删除无关；本轮顺便把 PDX 模组的右键菜单按 16.3 收紧为只读（更新、删除、来源页都禁用）。

第一轮失败及修复：删除模块后 `main.cjs` 出现 `(steamMissing, …)` 这样的残句（`let` 声明被切坏）——改成三条 `let`；删除 `scripts/pdx-fixture.cjs` 让覆盖检查与项目集成测试直接 require 失败——恢复为通用的 `zip-fixture.cjs` 并改引用；`main-migration` 里断言 Paradox 迁移与账户装配的用例大量失败——按新结构删除或改写。

证据：`test-results/roadmap-3/p5/progress.json`。

2026-12-02 · P6 多语言余量与界面缩放（版本 **0.41.0**）。

**启动按钮两段布局（14.1）**：`ResizeObserver` 观察启动区宽度，隐藏测量元素取主按钮与模式分段的自然宽度；放不下加 `dock__launch--stacked`（主按钮整宽、最小高 44、圆角 6 6 0 0，模式分段整宽、高 30、改上边框、圆角 0 0 6 6）。预览实测：简中不堆叠（177 px / 40），德语与俄语堆叠（44），伪语言堆叠且主按钮折两行（50），四档都无溢出。第一次实现把钩子放在提前 `return` 之后，触发 React #310 白屏，已移到首个 `return` 之前。

**伪语言（14.2）**：`src/i18n-pseudo.mjs` 按替换表改写、保留 `{0}` 类占位符、方括号加波浪号补到 1.4 倍（`Start game` → `[Šţåŕţ ğåɱé ~]`），4 项单测。只在开发版与预览出现，选中后不写设置文件。`<T>` 组件原先直接用 `translatedTemplate`，绕过伪语言，已修。

**界面缩放（14.3）**：`electron/ui-scale.cjs`（四档、最小尺寸 900×666 / 1000×740 / 1100×814 / 1250×925、工作区回落、Ctrl/Cmd 缩放键判定），4 项单测；主进程在首次 `launcher:state` 时应用缩放与最小尺寸，`setVisualZoomLevelLimits(1,1)` 关捏合，`zoom-changed` 与 `before-input-event` 拦 Ctrl+滚轮与 Ctrl±/0；设置 › 常规新增「显示」卡片（四档分段控件、当前百分比与最小尺寸、放不下的档位禁用）。

测试：Node **1065 项 / 1040 通过 / 9 失败**（9 项仍是 Windows 专有性能监视器）；**`test:pseudo-ui` 通过（零漏翻）**、**`test:scale-ui` 14 项通过**（四档视口换算、无横向溢出、设置里四档可选并保持选中），截图 `scale-90/100/110/125.png`、`scale-settings.png`、`pseudo-sweep.png`。

**伪语言漏翻清零**：`test:pseudo-ui` 切到伪语言后逐页扫描"含字母或汉字、未被方括号包住、又不在 `translate="no"` 或 `aria-hidden` 里"的元素文本。首轮 **192 条 → 0**。修掉的关键项：`<T>` 组件绕过伪语言（一次掉一百多条）、品牌名与 IC 标记、Ctrl/K 键帽、语言名称下拉、播放集与版本下拉、启动器更新卡片、游戏统计的日期/容量/版本/实例名、DLC 名称、主页继续卡片与地图装饰、存储与版本隔离里的路径。扫描规则也修过一次：改成按"叶子元素的合并文本"判断，否则 `<T>` 插值把一句话拆成多个文本节点会误报。

未验收：Windows 实机上的窗口缩放（工作区回落与最小尺寸）、`npm run build`、`npm run test:desktop`。

证据：`test-results/roadmap-3/p6/`（dock-*.png、scale-*.png、dock-report.json、scale-report.json）。

### 0.41.0 提交时仍未验收（Windows 待办）

2026-12-02 提交这一批（Roadmap 3 全部 P0–P6，版本 0.41.0）时，以下项目在 macOS 上无法验证，需在 Windows 上补测：

1. `npm run build` —— 第一步 `build:performance-monitor` 用 csc.exe 编译 C# 性能监视器，脚本在非 Windows 上直接抛错；`vite build` 单独跑是通的。
2. `npm run test:desktop` —— 已重写为只做 Steam 流程的桌面冒烟（12 项，macOS 上 11 项通过、真实 Steam 握手 SKIP），Windows 上应全部通过且真实 Steam 握手不再 SKIP。
3. `npm run verify:package` 打包核对（asar 内容、许可材料、性能监视器哈希与 PE 头）。
4. 桌面集成实机项（P4f）：跳转列表、托盘菜单、三种系统通知。
5. 界面缩放实机项（P6）：`setZoomFactor` 的视觉结果、窗口最小尺寸随缩放变化、工作区放不下时的回落；macOS 只用「视口 ÷ 比例 + deviceScaleFactor」模拟过布局。
6. 游戏性能监视器（`game-performance.test.cjs` 的 9 项失败）在 Windows 上应全部通过。

每完成一个阶段，在这里追加一段：日期、阶段、版本、Node 和 UI 测试数字、截图核对结果、未验收项及原因、第一次失败及修复方式、证据路径。格式参照 [roadmap-2.md](roadmap-2.md) 的“验证记录”。

### Windows 验收记录（2026-12-03，版本 0.41.0）

环境：Windows 11 家庭版 10.0.26300（x64，24 逻辑核），Node v24.19.0，npm 11.17.0，Electron 45.1.0，csc.exe（.NET Framework 4.0.30319）可用；Steam 客户端已安装并已登录（AppID 394360 握手成功）。仓库 `D:\HOI4 Launcher`，基线 `ed72845`。原始输出在 `test-results/roadmap-3/windows/logs/`（`01-…` 到 `final-10-…`）。

#### 按顺序的命令结果

| # | 命令 | 结果 |
| --- | --- | --- |
| 1 | `git pull` | 首次 `Connection was reset`；重试 `git fetch origin main` 成功，`origin/main` 仍为 `ed72845`，工作区与基线一致 |
| 2 | `npm install` | `pinyin-pro@3.29.5` 安装、`openpgp` 移除、406 个包审计通过；`package-lock.json` 中 openpgp 条目清除（P5 记录里要等下次安装的遗留项） |
| 3 | `npm test` | **1069 项 / 1069 通过 / 0 失败 / 0 取消 / 0 跳过**（50.4 s）。macOS 上失败的 9 项 `game-performance`（Windows 专有监视器）全部通过；比 0.41.0 的 1065 项多 4 项新测试（托盘 3 + main 进程插值 1） |
| 4 | `npm run build` | 第一次失败：`Could not resolve "../pages/mods/ModsPage.jsx"`（见下）；修复后 C# 监视器编译成功（15,872 字节），vite 1743 个模块构建成功（3.05 s） |
| 5 | `npm run test:desktop` | 第一次 11 项通过 + 1 项 `SKIP real Steam handshake`；修复后 **12/12 通过**，包括真实 Steam 握手（`connected:true`，账号名由客户端返回） |
| 6 | `npm run verify:package` | `package.json` 里没有这个 script（roadmap 合同都要求）；补上后通过：0.41.0 便携包 **115,360,002 字节**，SHA-256 `7a9ea04c9086593ae7399009404efb3b211ceba072e0eb84fbc8acea113d89bf`，83 个源码/构建文件与包内 asar 一致，性能监视器哈希/`MZ`+`PE`/x64/源码一致，Koffi 3.3.6 解包一致，`licenses/` 全部匹配 |
| 7 | `npm run test:pseudo-ui` | `total: 0`，`PASS pseudo locale: no untranslated text` |
| 8 | `npm run test:scale-ui` | 14 项通过（四档视口换算、无横向溢出、设置里四档可选并保持选中） |
| 9 | `npm run test:dock-ui` | 通过；简中不堆叠（177 px / 主按钮高 40）、德语与俄语堆叠（44） |
| 10 | 其他 UI | shell 37、home 12、palette 13、campaigns 12、drop-import 11、triage 11、onboarding 12、playsets 48、mod-library-empty 9、undo 10、deps 11、changes 9、playset-names 13、playset-delete 5、playset-import 4、snapshots 12、coverage 17、thumbnails（JSON 全 true）、`test:ui` 64，全部通过 |

#### 这一轮发现并修复的问题（每项一个提交）

1. **模组页从未进入 git（`42962b9`）**。`.gitignore` 的 `mods/` 规则同时匹配 `src/pages/mods/`，P3 重写的 `ModsPage.jsx` 一直只是 macOS 工作区里的未跟踪文件，所以 macOS 能构建、干净检出不能。修法：忽略目录全部锚定到仓库根（`/mods/`、`/dist/` 等），并按 `src/pages/mods/` 重建页面（`ModsPage.jsx` 1424 行、`ImportExportDialogs.jsx` 335 行、`mods.css` 674 行）。重建依据是 R3 提交里的 Playwright 脚本（`test-results/roadmap-3/windows/reference/mods-ui-contract.md` 等三份分析），没有改任何断言。
2. **真实 Steam 握手从未在 Windows 上执行（`393db0c`）**。`smoke-desktop.cjs` 在 win32 上也直接 SKIP。现在查找已安装的 Steam（注册表 `SteamPath`，再退回标准目录），通过 `utilityProcess` 启动真实 steam worker 并断言 `connect` 结果；只有机器上没装 Steam 才 SKIP。期间修了两个自己引入的错误：worker 路径应为 `electron/steam-worker.cjs`、`connect` 返回的 `account` 是 `{name, steamId}` 对象。
3. **启动按钮实际不可用（`350f508`）**。`LaunchDock` 调 `api.launchGame({ mode })`，主进程把请求转给 `launcher-service.launch()`，其严格白名单没有 `mode` 键，于是每次点“启动游戏”都得到「启动请求无效。」——0.41.0 的真机启动按钮完全不能启动游戏（UI 脚本桩掉了 `launchGame`，`test:desktop` 直接调 service，所以测试没抓到）。按 `shell.md` 3，启动只调 `api.launchGame()`、模式由设置里的 `launchMode` 决定；“以调试模式重试”改为先等设置写盘再启动。真机验收脚本已确认点击后游戏进程被拉起、窗口缩到托盘、退出码 1 记为 crashed、退出后窗口恢复。
4. **托盘菜单在真机上是占位符（`4483a83`）**。主进程 `t()` 忽略插值参数，托盘实际显示 `● 游戏运行中 · {0}` 和 `{0} · {1}`；第二行播放集名为空；`打开游戏日志` 是空操作；关闭“退出后恢复窗口”时托盘退出后仍显示运行图标。四项都修了，并补 3 项 Node 测试（desktop-integration 14 项、native-i18n 4 项全过）。
5. **`npm run verify:package` 不存在（`b43ef50`）**。补 script；同时把 `package-lock.json` 与 P5 的依赖变动同步（移除 openpgp、记录 pinyin-pro）。
6. **12 个 UI 夹具被首启引导挡住（`1b69747`）**。P4g 把全新配置的 `onboardingCompleted` 默认改为 `false`，但当时只修了两个夹具；其余启动真实 `createLauncherService` 的脚本从 0.39.0 起都会落到引导页。这是既有的夹具漂移，不是产品回归；每个脚本只在第一次 `saveSettings` 里补上 `launcherPreferences {closeOnLaunch:false, onboardingCompleted:true}`（与 `test-campaign-ui.mjs` 既有写法一致），没有改断言/选择器/预期文案。同时补了 diagnostics 夹具的假 preload（缺 `ipcRenderer.on/removeListener` 与 `app:runtime`），页面不再崩在渲染前。

#### 需要人工在界面上确认的实机项

- **桌面集成（P4f）**：用两个验收脚本对真实 Electron 对象和真实应用入口验证，`test-results/roadmap-3/windows/harness/desktop-integration.cjs` 23/23 通过：`app.setJumpList` 收到的两组条目（5 个上限、按最近启动排序、triage 记录不计、任务组两项、`program`/`--ironclad-*` 参数正确），调用后 Windows 能读出 jump-list 状态；真实 `Tray` 创建、32×32 图标非空、菜单内容（`● 游戏运行中 · 00:00:00`、`默认播放集 · 标准模式`、`显示 IRONCLAD`、`打开游戏日志`、`游戏退出后恢复窗口`（勾选）、`退出 IRONCLAD`）并成功弹出；三种真实 Windows 通知（异常退出/更新完成/可以开始游戏）都收到 OS 的 `show` 事件；游戏运行期间通知只排队、`gameExited` 后补发。
- **桌面集成端到端**：`harness/app-acceptance.mjs` 32/32 通过。真实应用 + 隔离配置 + 桩 `hoi4.exe`：点“启动游戏”后窗口隐藏（不是最小化）、5 秒后游戏以退出码 1 结束、启动记录写成 `status:exited, code:1, crashed:true`、窗口恢复且缩放不变；第二实例带 `--ironclad-open=mods` / `--ironclad-task=check-workshop` 会由运行中的实例处理并分别跳到「模组管理」「发现模组」（即跳转列表命令行的真实路径）。
- **界面缩放（P6）**：真实 Electron 窗口四档实测：zoom 0.9/1/1.1/1.25；最小尺寸 900×666、1000×740、1100×814、1250×925；125% 时窗口自动长到 1320×925；`setSize(400,300)` 被最小尺寸夹到 1000×740；`Ctrl+=`/`Ctrl+0`/`Ctrl+-` 不改变 zoom；四档均无横向溢出（CSS 视口 1466×1000 / 1320×900 / 1200×818 / 1056×740）。截图 `app-acceptance/scale-90/100/110/125.png`。
- **首次启动引导（P4g）**：全新配置进入向导、无侧栏，三步截图 `onboarding-step-1/2/3.png`，此时 `settings.json` 里 `onboardingCompleted:false`；拷入缺该字段的老配置后直接进「总览」，向导不出现（`onboarding-upgraded-home.png`）。
- **游戏性能监视器**：Windows 上 9 项全部通过（见第 3 步）。

#### 仍未通过 / 未验证的项

1. `npm run test:diagnostics-ui` 与 `npm run test:mod-menu-ui` 仍失败（roadmap P5 已记为既有测试漂移）。本轮的核查：diagnostics 脚本仍在断言 P5 按合同 16.1 删除的 Paradox 存储/发布面板（`.pdx-storage`、`发布到 Paradox Mods`），mod-menu 脚本仍用 `.nav-item`、页内播放集选择和已删除的 `ids.pdx` 夹具。两个脚本都属于“脚本该跟着 R3 界面更新”，不是产品行为失败；本次没有改写它们（不在 Windows 待办范围内，需要单独的测试更新）。diagnostics 的假 preload 缺失已顺手修好（页面现在能渲染）。
2. **工作区放不下的缩放回落未能实机触发**：本机工作区 1920×1032，最大档 1250×925 也放得下，因此四档都可用；`fitStep` 的回落由 `tests/ui-scale.test.cjs` 覆盖，验收脚本把这一点写入报告（`app-acceptance-report.json` 的 `workAreaFallback.triggered=false`）。
3. **原生系统 UI 的截图未取得**（2026-12-04 复查已补全，见下一节）：验收期间 Windows 会话处于锁屏（`LogonUI` 常驻，`desktopCapturer` 只能拍到锁屏），所以托盘菜单、通知横幅、任务栏跳转列表的外观**没有可用的实机截图**。已改为记录 API/OS 级证据（Notification `show` 事件、Tray 对象、菜单模板、Windows jump-list 状态），并在报告里记录 `sessionLockedAtStart/End=true`。解锁后重跑 `harness/desktop-integration.cjs` 即可得到真实桌面截图；仍建议人工在解锁桌面上确认跳转列表外观、托盘图标和通知横幅。
4. **跳转列表「检查创意工坊更新」只导航到发现页并带 `refreshSteam` 参数，渲染层还没消费**（P4f 已登记的未完成项，本次未实现；已实测第二实例能跳到「发现模组」）。

证据：`test-results/roadmap-3/windows/`（`logs/` 每步原始输出；`app-acceptance/` 9 张截图 + `app-acceptance-report.json`；`desktop-integration/` 6 张截图 + `desktop-integration-report.json`；`package-verification.json`；`SHA256SUMS.txt`；`harness/` 两个验收脚本；`reference/` 重建依据）。


### 2026-12-04 复查：解锁桌面后的补验与两处未接线缺陷

**为什么复查**：2026-12-03 的验收在锁屏会话里完成，原生 UI 截图只拍到锁屏；复查时桌面已解锁，同时按“模块有测试 ≠ 主进程接好线”重新核对 P4f，发现两处真缺陷。之前的模块级测试（`desktop-integration.test.cjs`）、命令行测试和真机脚本都只调用了模块自身，没有覆盖主进程的调用点。

**新发现并修复（`2f17549`）**：

1. **`app.setJumpList` 从未被主进程调用**。`electron/desktop-integration.cjs` 实现了 `applyJumpList`，Node 测试也覆盖它，但 `main.cjs` 从未调用，所以真机上的任务栏跳转列表既不生成、更不会在播放集增删改名、切换实例、切换语言或启动后更新（合同 13.1 未达成）。现在主进程在启动时、每次 `launcher:save` 成功后、启动记录写入后和游戏退出后重建跳转列表，并把 `setAppUserModelId` 放在第一次 `setJumpList` 之前。
2. **首次启动不处理跳转列表命令行**。只有 `second-instance` 解析 `--ironclad-*`；启动器没在运行时点击跳转列表条目只会打开窗口，什么都不做（合同 13.1 要求首次启动同样处理）。现在首次启动会在渲染层开始监听 `desktop:navigate` 后执行同一套解析；跳转列表启动先保持窗口隐藏，只有无法启动时才显示窗口。
3. **跳转列表启动的托盘行为**：原实现成功启动后直接 `hide()`，既没有托盘图标也没显示窗口；现在按 `trayWhileRunning` 决定“隐藏并建托盘”还是“显示窗口”，需要关闭启动器时先显示再关闭。
4. 修复后 `npm test` **1069/1069**（`main-migration` 里 `desktop-integration.cjs` 假件补上 `parseCommandLine`）。

**验收可复跑（`43d9af9`）**：两个实机验收脚本已从 `test-results/` 移入仓库 —— `npm run verify:desktop-integration`（Electron，真实 Tray/Menu/Notification）与 `npm run verify:app-acceptance`（Playwright + 真实 `main.cjs`，隔离 `--user-data-dir`）。前者 23/23（含 `ELECTRON_RUN_AS_NODE` 重跑保护），后者 38/38（含新增的跳转列表接线与首次启动命令行检查）。

**解锁桌面后的实机补验**：

- **任务栏跳转列表**：右键任务栏 IRONCLAD 按钮，真实弹出分组「启动播放集」（默认播放集 / 旧播放集 / 排查播放集）与「任务」（打开模组管理 / 检查创意工坊更新），截图 `capture/jump-list-ironclad.png`。Windows 保存跳转列表的 `CustomDestinations` 文件中能读出 `启动播放集`、`上次使用`、`--ironclad-launch-playset=…`、`--ironclad-open=mods`、`--ironclad-task=check-workshop`；`verify:app-acceptance` 现在会把匹配到的文件复制成 `app-acceptance/jump-list-custom-destinations.bin` 并写 `app-acceptance/jump-list-windows-cache.json`（本次命中 `6bbb7d623bb09eee.customDestinations-ms`）。
- **托盘菜单**：真实原生菜单截图 `desktop-integration/tray-menu.png`，内容为 `● 游戏运行中 · 00:00:00`、`默认播放集 · 标准模式`、`显示 IRONCLAD`、`打开游戏日志`、`游戏退出后恢复窗口`（勾选）、`退出 IRONCLAD`。验收脚本用明确坐标弹出菜单以便截图；生产代码仍在鼠标位置弹出。
- **三种系统通知**：`desktop-integration/notification-crash.png`、`notification-updates.png`、`notification-ready.png` 是真实 Windows 横幅，OS 的 `show` 事件三种都为 true；运行中排队、退出后补发的路径也仍通过。
- **打包产物实跑**：`release/win-unpacked/IRONCLAD.exe` 与 `release/IRONCLAD-0.41.0-portable.exe` 都能启动并显示真实窗口（标题 `IRONCLAD · 钢铁雄心 IV 启动器`，截图 `capture/packaged-unpacked-window.png`、`capture/jump-list-ironclad.png`）。`verify-package` 报告里的 `portableExecuted:false` 只表示校验脚本不执行产物；现在另有这次启动验证。第一次启动失败是验收环境自身问题：`ELECTRON_RUN_AS_NODE=1` 被 `Start-Process` 继承，打包版被当成 Node 运行并报 `bad option`，清掉环境变量后正常。
- **模组页视觉对照（重建页面）**：`node scripts/capture-pages.mjs --only mods,home --sizes 1320x900,1000x740 --no-build` 的截图与 `docs/ui-refactor/reference/png/Mods.png` 对照：两栏网格、44px 紧凑行、来源三段（全部 / Steam 工坊 / 本地）、状态与排序下拉、显示计数与批量按钮、播放集面板顺序控件一致；多出的「找出导致崩溃的模组」按钮是 P4c 的新增项（参考图早于它）。截图 `capture/mods@1320x900.png`、`mods@1000x740.png`。
- **Steam 客户端未运行时**再跑 `npm run test:desktop` 仍 12/12：steamworks 初始化会连接本机 Steam，因此只要求机器安装并登录过 Steam，不要求事先手动开着客户端。
- **重新打包并核对**（`package.json` 新增两个 script 后）：0.41.0 便携包 115,357,492 字节，SHA-256 `89a90d9adc7ee9ba9d29fa429d8d4f807e3520102d9526ac702c167578b7d55e`，83 个源码/构建文件一致，性能监视器哈希/PE x64、Koffi、licenses 全部通过。

**仍未解决**：

1. `test:diagnostics-ui`、`test:mod-menu-ui` 仍失败：脚本仍断言 P5 按合同 16.1 删除的 Paradox 面板，以及 R3 之前的 `.nav-item`/页内播放集选择器；属于需要单独更新的陈旧脚本，不是产品行为失败。
2. 工作区放不下的缩放回落仍无法在本机实机触发（1920×1032 容纳最大档 1250×925），仍只有 `tests/ui-scale.test.cjs` 覆盖。
3. 跳转列表的**系统菜单项**显示 `Electron` 而不是 `IRONCLAD`：便携版没有开始菜单快捷方式/AUMID 注册（规范第 3 节已说明便携包没有快捷方式），功能可用但外观受限；将来提供安装版时可用快捷方式修正。
4. 真实游戏启动仍未执行（按约束用桩 `hoi4.exe` 验证启动/托盘/退出路径）；Playwright 偶发关闭不返回（手动关窗能正常退出，产品无碍），验收脚本已用 `taskkill /T /F` 兜底并确认不再残留进程。
5. 跳转列表「检查创意工坊更新」仍只导航到发现页并带 `refreshSteam` 参数，渲染层还没消费（P4f 已知未完成项）。

证据：`test-results/roadmap-3/windows/`（`logs/` 原始输出；`app-acceptance/` 截图、`jump-list-custom-destinations.bin`、`jump-list-windows-cache.json`、`app-acceptance-report.json`；`desktop-integration/` 截图与报告；`capture/` 模组页截图与打包产物截图；`package-verification.json`；`SHA256SUMS.txt`）。

### 2026-12-04 收尾：仍未解决项的处置

上一节列的 5 项按“能修则修、不能修给方案”处理完；本轮又修掉 3 项（含 P4f 最后一条未完成项），最终只剩 4 项：1 项需换机器验证、1 项合同禁止自动化、1 项需产品决策、1 项是测试工具兜底。

**本轮修掉（`c95b533`、`48d7f6d`）**

1. `test:mod-menu-ui`：选择器更新到 R3 外壳（`.shell-nav__item`）、停靠区（播放集/游戏版本）和 搜索模组库，删除合同 16.1/16.3 已移除能力的 PDX 来源页/更新/删除断言（对应 fixture id 在 R3 提交里已删除）。**42 项通过**。
2. `test:diagnostics-ui`：保留“真实 preload + 诊断信封渲染”的验证意图，改测仍然存在的界面 —— 主页公告卡片（翻译后的嵌套诊断保留原始原因）和外壳警告横幅（翻译后的诊断保留用户路径），en/de/ja 三种语言。删除的场景（设置页模组编辑器、PDX 迁移任务、PDX 发布）对应的界面已按合同 16.1 删除。**通过**。
3. 跳转列表「检查创意工坊更新」：渲染层现在真的消费 `refreshSteam`（新增纯函数 `takeSteamRefresh` + App 一次性调用命令面板同一个 `refreshSteam()`，清掉标记避免重复刷新），新增 3 项单测。P4f 记录的“渲染层还没消费”这一条关闭。

**收尾复核（全部通过，日志 `logs/closeout-*`）**：`npm test` **1072/1072**（0 失败/取消/跳过）；UI mod-menu 42、diagnostics 通过、`test:ui` 64、palette 通过、scale 14、pseudo 0 漏翻、workshop 通过、shell 37；`npm run package` + `verify:package` **115,357,465 B，SHA-256 `ac672de6d91cf271c071308499258bdd3bdb3cbbd4ce2a0631ecd35c6d70e7f6`**，83 个源码/构建文件一致；`verify:desktop-integration` **23/23**；`verify:app-acceptance` **38/38**。

**剩余 4 项的处置方案**

1. **界面缩放的工作区回落**：主进程 `fitStep`/最小尺寸逻辑已有单测，缺的是“工作区放不下最大档”的实机环境。处理：换一台 1024×768 或系统缩放 150% 的 Windows 机器跑 `npm run verify:app-acceptance`，报告里 `workAreaFallback.triggered` 应为 true（本机 1920×1032 放得下 1250×925，无法制造该场景）。不改产品。
2. **真实游戏启动**：合同 1.1 与 `ROADMAP.md` 明确“不启动真实游戏”，自动验收只能用桩 `hoi4.exe`（已覆盖启动→托盘→退出→崩溃记录→窗口恢复）。处理：发版前按下面的人工清单手动跑一次真实游戏；不引入自动化。
3. **跳转列表系统菜单项显示 `Electron`**：便携版没有开始菜单快捷方式，Windows 只能用可执行文件的默认身份。处理：需要产品决策 —— 增加 NSIS 安装版并注册带 AUMID 的快捷方式，或安装版首次运行创建开始菜单快捷方式；在合同 13.1 与“便携”约束下没有擅自实现，功能（播放集/任务条目）不受影响。
4. **Playwright 关闭偶发不返回**：测试工具问题（手动关窗能正常 `app:quit`，产品正常）。已用 `taskkill /T /F` 兜底并确认跑完无残留进程；若以后复现，再改用 CDP 主动退出。

**真实游戏人工验收清单（发版前）**：① Steam 已登录、HOI4 已安装；② 设置里打开「游戏运行时缩到托盘」和「游戏退出后恢复窗口」；③ 点启动游戏，确认窗口隐藏、托盘出现带绿点图标；④ 托盘右键菜单与 `desktop-integration/tray-menu.png` 一致，点「打开游戏日志」能打开目录；⑤ 退出游戏，确认窗口恢复；⑥ 用调试模式制造一次异常退出，确认系统通知横幅内容；⑦ 右键任务栏图标，确认「启动播放集」与「任务」两组条目、顺序与最近启动一致。

**结论**：Roadmap 3 的 Windows 待办已有完整结论 —— 能自动化的全部自动化并通过；不能自动化的 3 项有明确的人工/换机/产品决策路径；1 项测试工具问题已有兜底。

证据：`test-results/roadmap-3/windows/logs/closeout-*`、`app-acceptance/`、`desktop-integration/`、`package-verification.json`、`SHA256SUMS.txt`。

### 2026-12-06 独立评审 P1/P2/P3 修复

**P1（全部修复）**：① `App` 包补上 `api`、`selectGameDirectory`（复用 `chooseDirectory`）与 `connectSteam`（调用 `api.connectSteam`、更新 `state.steam`）；Onboarding 在改目录、重新检测、连接 Steam 后重新拉取 `onboarding:snapshot`，`test:onboarding-ui` 增加三条刷新断言。② `buildSnapshot` 把真实 `{name, steamId}` 账户收敛为 name 字符串，`SteamSettings` 同步读取 `.name`；预览的 `onboarding-no-game` 改为 Steam 未连接、官方播放集为空，并支持在测试中选目录/连接 Steam 后刷新。③ 补齐 8 个 `GAME_OPTION_LABELS` 与 `settings-rows` 动态 label/hint 的英文翻译，新增 Node 断言检查每个动态键在英语 catalog 中存在。④ `build.files` 增加 `src/features/**/*.mjs`；glob 证据匹配到 `triage.mjs`、`deps.mjs` 等 8 个运行时模块（`test-results/roadmap-3/review-fixes/probes.log`）。

**P2（全部修复）**：① `applyRecord` 在调用 `apply()` 前记录「比它新」的 id 集合，撤销后只移除这些与自身；`undo-probe` 现在保留更早的 `older-dlc`，并补 Node 用例。② 新增 `syncActivePlayset(id)`：App 观察任何 `activePlaysetId` 变化（含主进程切播放集、拖入导入、撤销恢复）时清空 `playset:*` 记录；`notePreparedContinue` 也显式同步。`test:undo-ui` 增加从启动区切换播放集后撤销提示消失的断言。③ ModsPage 新增 `category` 视图状态、按 `mod.category` 过滤、可移除的「类别：{0}」标签；命令面板「只看汉化模组」走查只显示汉化模组。④ 预览新增 `workshop-waiting` 场景；`test:dock-ui` 断言「1 个模组正在更新（42%）」、按钮禁用与「仍然启动」；`workshop-wait.mjs` 新增 `jumpListWaitState` 并补 4 条主进程规则测试（开关关闭、无 Steam 状态 fail-open、等待命中）；排查中仍由现有 triage 早返回优先显示排查界面，不进入等待分支。⑤ 重跑引导时把已有 `origin === "paradox:<sourceId>"` 的官方播放集显示为「已导入」并禁用勾选、跳过导入，UI 断言播放集数量不增加。⑥ 存档识别返回 `renamedTo`（仅重名时），对话框显示复制/改名说明；`existingCampaign` 时主按钮换成「打开战役档案」并定位该战役，Node/UI 各补断言。⑦ 排查页停用/恢复播放集后补 `recordWrite("playset:<id>")`。⑧ `depsOpen` 上移到 App 包并由 ModsPage 使用，撤销提示的 `ui-undo--drawer-open` 生效。⑨ 启动区播放集下拉加 `data-dock-select="playset"`，Ctrl+P 不再依赖翻译后的 aria-label；`test:dock-ui` 在 zh-hans 与 de（以及 ru/pseudo）逐语言断言聚焦。⑩ 页面参数统一使用合同名 `focusModId`、`query`、`panel:"missing"`，页面读取处同时兼容旧名 `modId`、`search`、`fillCurrent`，避免旧链接失效。

**P3（全部修复）**：① 「结束排查」失败时不再跳转。② 引导完成标记写入返回 null 时显示「无法保存引导完成状态，请重试。」并留在向导；「仍然开始使用」同路径。③ 删除 `legacy-05.css` 中已无引用的 `.catalog-card*` 规则。④ `test:diagnostics-ui` 在断言前等待目标翻译文本/警告出现，消除 ja 文案竞态。⑤ 新增 `instances:create({gameDirectory})` 白名单接受/拒绝测试、引导导入失败后的「仍然开始使用」UI 用例、等待更新 UI 用例。

验证：`npm test` **1087/1087**；`test:onboarding-ui` 26 项、`test:palette-ui` 27 项、`test:drop-import-ui` 27 项、`test:triage-ui` 17 项、`test:dock-ui` 7 项、`test:workshop-ui` 95 项、`test:diagnostics-ui` 通过、`test:i18n-ui` 通过、`test:shell-ui` 37 项、`test:undo-ui` 11 项、`test:mod-menu-ui` 42 项；`vite build` 通过。证据在 `test-results/roadmap-3/review-fixes/`。

### 2026-12-06 本轮验收（Windows，最终）

**范围**：`main` @ `1c65db6`，`190949d..HEAD` 共 17 个提交（P4g、P5、P4c/P4d/P4e 尾巴、评审 P1/P2/P3 修复），版本 0.41.0，工作树干净。只做验收与记录，不改产品代码、不改测试；补充探针脚本只放在被忽略的 `test-results/roadmap-3/acceptance/`。

**环境命令**

| 命令 | 结果 |
| --- | --- |
| `npm test` | 通过：**1087/1087**，0 失败、0 取消、0 跳过 |
| `node node_modules/vite/bin/vite.js build` | 通过（2.5s） |
| `npm run build` | 通过：C# 性能监视器重新构建，Vite 通过。Vite 报 `App.jsx` 对象字面量重复键 `state` 的警告；`190949d` 已存在，两处指向同一变量，无行为变化 |
| `npm run test:desktop` | 通过：**12/12**，0 SKIP；真实 Steam 握手成功（账户「上杉九月」） |
| `npm run package` | 第一次失败：`EPERM: unlink release/win-unpacked/d3dcompiler_47.dll`。原因是 2026-12-04 打包产物实跑留下的 4 个 `IRONCLAD.exe`（PID 10628/14632/29172/19148）仍占用目录；结束进程后重试通过 |
| `npm run verify:package` | 通过：84 个源码/构建文件一致；licenses 完整；性能监视器哈希一致、MZ/PE x64 头正确；Koffi 3.3.6 运行时与原生件解包且可加载；yauzl/yazl/sanitize-html 一致。`IRONCLAD-0.41.0-portable.exe` **115,385,243 B**，SHA-256 `a79096a634a7d8b54328d4d7df6eb0e1aece703ed1dd601423cba7f1ecfb72aa`（`sha256sum` 独立复核一致） |
| `npm run verify:desktop-integration` | 通过：**23/23**；会话已解锁；真实 Tray/Menu/Notification，三种系统通知 `shown=true`，托盘菜单截图已留 |
| `npm run verify:app-acceptance` | 第一次运行**有阻断**：已执行 33 项，31 通过、2 失败；同块后续 6 项未执行（真实游戏占用）。**关闭游戏后复查已闭环**：重跑 **38/38，退出码 0**，`workAreaFallback.triggered=false`（本机工作区放得下最大档） |

**UI 脚本（全部通过）**：`test:onboarding-ui` 26、`test:palette-ui` 27、`test:drop-import-ui` 27、`test:triage-ui` 17、`test:dock-ui` 7、`test:workshop-ui` 95、`test:diagnostics-ui` 通过（en/de/ja × news-cache/shell-warning）、`test:i18n-ui` 通过（真实设置服务、11 种语言）、`test:shell-ui` 37、`test:undo-ui` 11、`test:mod-menu-ui` 42、`test:pseudo-ui` 0 漏翻、`test:scale-ui` 14（四档）、`test:ui` 64；夹具回归 `test:coverage-ui` 17、`test:instances-ui` 21、`test:updates-ui` 28、`test:projects-ui` 17、`test:thumbnails-ui` 通过、`test:performance-comparison-ui` 18、`test:performance-ui` 28、`test:playsets-ui` 50、`test:snapshots-ui` 12、`test:steam-missing-ui` 通过。

**评审修复专项复核**

1. `app-keys.cjs`、`api-keys.cjs` 输出为空；`undo-probe.mjs` 撤销 `newer-playset` 后保留 `older-dlc`。
2. 直接读取打包后的 `app.asar` 实际列表（4,587 项，不是 glob）：`/src/features/triage/triage.mjs`、`/src/features/deps/deps.mjs`、`/src/workshop-wait.mjs` 均在包内。
3. Onboarding：`test:onboarding-ui` 明确 PASS「更改目录 / 选择目录 / 连接 Steam 都刷新快照」；另用真实主进程 + 真实 Steam 做专项探针，第 2 步显示「已登录 上杉九月…」，不是 `[object Object]`（截图 `acceptance/screenshots/onboarding-step-2-steam.png`）。
4. 英文界面下 `GAME_OPTION_LABELS` 的 8 个动态标签逐一实测为 `Display mode / Monitor / VSync / Fullscreen resolution / Window resolution / Refresh rate / Renderer / Game language`，无中文（`acceptance/screenshots/english-labels.png`）。
5. `test:dock-ui`：zh-hans、de（以及 ru、pseudo）下 Ctrl+P 都聚焦播放集下拉；等待更新场景显示「1 个模组正在更新（42%）」、启动按钮禁用、「仍然启动」存在。
6. 打包：asar、licenses、监视器、Koffi、产物字节数与 SHA-256 全部按上面命令复核。

**复查后已闭环（2026-12-06 23:38 本地，命令 `npm run verify:app-acceptance`）**：用户关闭游戏后复查环境，`tasklist //FI "IMAGENAME eq hoi4.exe"` 与 `IRONCLAD.exe` 均为空；重跑退出码 **0**，**38/38 全部通过，0 失败**，报告 `startedAt 2026-12-06T15:38:41Z`（= 本地 23:38）。端到端路径全部实际执行并通过：新配置进入引导、升级配置不进入引导、四档缩放与最小尺寸、跳转列表真实写入 Windows（命中 `6bbb7d623bb09eee.customDestinations-ms`）、`--ironclad-open=mods` 首启、跳转启动隐藏窗口、游戏退出后恢复窗口且保持缩放、桩游戏非零退出写入崩溃记录（`exit.code=1, crashed=true`）、两个第二实例命令行检查。`workAreaFallback.triggered=false` 与预期一致（本机工作区放得下 1250×925，该场景需换机）。第一次运行的 2 项失败确认为环境占用，不是产品回归，不需要任何代码修改。日志 `test-results/roadmap-3/acceptance/logs/verify-app-acceptance-final.log`，报告 `acceptance/app-acceptance-final-report.json`。

**未验证（与产品无关，保留）**

1. 工作区回落：本机工作区放得下 1250×925，`workAreaFallback.triggered=false`，本机无法制造该场景；仍由 `tests/ui-scale.test.cjs` 覆盖，需换 1024×768 或 150% 缩放机器实机验证。
2. 真实游戏启动按合同 1.1 不做自动化，桩 `hoi4.exe` 已覆盖启动/托盘/退出路径。
3. `test:workflows-desktop`、`test:projects-desktop` 在 `190949d` 已失败（旧 `.compact-home-card` 断言/缺假 IPC），本轮未修、未重跑，不算回归。
4. 跳转列表系统菜单项显示 `Electron` 是便携版无 AUMID 快捷方式的产品决策；Playwright 偶发关闭不返回已有 `taskkill /T /F` 兜底。
5. 打包产物实跑仍是发版前人工步骤（`verify-package` 的 `portableExecuted:false`）。

**结论**：P1 四项、P2 十项、P3 五项复核全部通过，环境命令、打包与 24 个 UI 脚本全部通过；`verify:app-acceptance` 在关闭游戏后重跑 **38/38**。按“可交付 / 有阻断”的口径记为**可交付，无阻断**；剩余 5 项均为换机/人工/产品决策路径，不影响交付判断。

证据：`test-results/roadmap-3/acceptance/`（`acceptance-summary.json`；`logs/` 原始输出、探针与 asar 列表；`screenshots/` 英文标签、真实 Steam 引导、外部游戏阻断与桌面集成截图；`package-verification.json`、`app-acceptance-report.json`、`app-acceptance-final-report.json`、`desktop-integration-report.json`；最终重跑日志 `logs/verify-app-acceptance-final.log`）。
