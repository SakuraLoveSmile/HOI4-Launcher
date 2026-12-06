# Roadmap 3 剩余工作

> 记录于 2026-12-03。基线：`main` = `2553967`（含 `7169f9a` 修好干净检出、`2553967` 接上 `refreshSteam`），版本 0.41.0。
> Roadmap 3 的 P0–P6 都已实现，下面的清单是**尚未完成或尚未验收**的部分，按优先级排列。
>
> 2026-12-06：独立评审的 4 个 P1、10 个 P2 与 5 个 P3 已全部处置（见 `roadmap-3.md` 末节）。页面参数统一为合同名 `focusModId` / `query` / `panel:"missing"`，页面读取处仍兼容旧名 `modId` / `search` / `fillCurrent`。
>
> 2026-12-06 最终验收（Windows，`main` @ `1c65db6`）：`npm test` 1087/1087、`npm run build`、`npm run test:desktop` 12/12（真实 Steam 握手）、`npm run package` + `verify:package`、`verify:desktop-integration` 23/23，以及 24 个 UI 脚本全部通过。`verify:app-acceptance` 第一次因验收机上真实 `hoi4.exe`（PID 29880）运行而 2 项失败；用户关闭游戏后复查无残留进程，重跑 **38/38、退出码 0**，已闭环。详见 `roadmap-3.md` 的「2026-12-06 本轮验收」。

## 0. 现在在哪

- 代码：P0–P6 全部在本地 `main`；本地 `main` 比 `origin/main` 领先 35 个代码提交（另有验收文档提交），**尚未推送**（推送需用户授权）。干净检出可以构建。
- Windows 侧 2026-12-06 完成最终验收（见 `docs/roadmap-3.md` 的「2026-12-06 本轮验收」）：环境命令、打包和 24 个 UI 脚本全部通过；`verify:app-acceptance` 在关闭游戏后重跑 **38/38**，无阻断。
- macOS 侧旧记录：`vite build`、`test:pseudo-ui`、`test:scale-ui`、`test:dock-ui`、`test:mod-menu-ui` 通过；`game-performance` 的 9 项已在 2026-12-06 的 Windows `npm test`（1087/1087）中全部转绿。

## 1. 已关闭：把 Windows 的修复合并回来（本地完成，未推送）

2026-12-06 复核：这 6 个提交（及其后的评审修复）都已进入本地 `main`，干净工作树可以构建和打包；远程 `origin/main` 仍落后 35 个代码提交，推送需要用户明确授权。

Windows 上做了 6 个提交，远程查不到（`git cat-file` 全部 missing）：

| 提交 | 内容 |
| --- | --- |
| `42962b9` | `.gitignore` 吞掉 `src/pages/mods/`，并按截图重建模组页 |
| `393db0c` | 真实 Steam 握手：`smoke-desktop.cjs` 在 win32 也 SKIP |
| `350f508` | 启动按钮：`launchGame({ mode })` 被主进程白名单拒掉 |
| `4483a83` | 托盘菜单插值没生效（`{0}` 字面量）等 4 项 |
| `b43ef50` | 补 `npm run verify:package` 与 lockfile |
| `1b69747` | 12 个 UI 夹具被首启引导挡住 |

**合并注意**：`42962b9` 与已推送的 `7169f9a` 重叠。`7169f9a` 保留了 macOS 工作区里的**原始**模组页文件；`42962b9` 是从参考截图与 Playwright 脚本**重建**的同名文件。合并时只能留一份，建议：

1. 以 `7169f9a` 的文件为底（原始实现），逐项对比 `42962b9` 的重建版，把重建版里更完整的地方（例如 `ImportExportDialogs.jsx`、`mods.css` 的细节）挑出来补进来；
2. 其余 5 个提交直接 cherry-pick；
3. 合完在 Windows 上重跑 `npm test`、`npm run build`、`npm run test:desktop`、`npm run verify:package`。

## 2. macOS 侧可以立刻做

### 2.1 十二个 UI 夹具补 `onboardingCompleted`（已关闭）

2026-12-06 复核：12 个脚本全部通过（i18n/workshop 也通过），无需再改。

P4g 把全新配置的 `onboardingCompleted` 默认改成 `false`，这些脚本启动真实 `createLauncherService` 后会落到引导页，导航按钮反复卸载：

```
test-coverage-ui  test-game-instances-ui  test-i18n-ui      test-launcher-updates-ui
test-mod-projects-ui  test-mod-thumbnails-ui  test-performance-comparison-ui  test-performance-ui
test-playsets-ui  test-snapshots-ui  test-steam-missing-ui  test-workshop-ui
```

做法：每个脚本第一次 `saveSettings({...})` 里补 `launcherPreferences: { closeOnLaunch: false, onboardingCompleted: true }`（照 `scripts/test-campaign-ui.mjs` 现有写法），**不改断言**。

验收：`test:playsets-ui` 转绿；其余 11 个逐个跑一遍记录退出码。这是 Windows `1b69747` 的同款修复，先做完，那边就不必再改一遍。

### 2.2 重写 `test:diagnostics-ui`（已关闭）

2026-12-06 复核：`test:diagnostics-ui` 通过（en/de/ja × 新闻缓存/外壳警告），不再断言 P5 已删除的 Paradox 面板。

现状：夹具已经能渲染（补了 `ipcRenderer.on/removeListener`、`app:runtime` 的 workArea），但断言的是 P3 之前的首页/新闻结构，卡在「远端原文 设置」。

要覆盖的三条诊断文本：

1. 新闻缓存提示（`{0} 当前显示上次缓存。`）—— 按 P3 之后的首页「官方公告」卡片重写定位；
2. 游戏设置写入失败（`无法安全修改游戏设置，请修复该文件：{0}。{1}。`）；
3. 模组临时文件被保留（`{0} 临时文件因权限或其他写入被保留，请检查：{1}`）。

也可以把这三条并入 `test:i18n-ui`，避免再维护一套夹具。

### 2.3 补全跳转列表「检查创意工坊更新」的语义（已关闭）

2026-12-04 已由渲染层消费 `refreshSteam`（`takeSteamRefresh` + `refreshSteam()`，含 3 项单测）；2026-12-06 `verify:app-acceptance` 的跳转列表检查通过，`test:workshop-ui` 95 项通过。

`2553967` 让发现页消费 `pageParams.refreshSteam`，但当前只是 `app.refreshSteam()` 重读 Steam 状态。真正的「检查更新」应当触发一次工坊更新检查（读取订阅的 `needsUpdate`/`downloading`），并在有更新时按 `shell.md` 3.1 显示等待状态。需要先在 `getSteamState` 返回值上确认可用字段，再补 UI 断言。

## 3. 产品功能的尾巴（来自各阶段记录的「未完成」）

| 阶段 | 未完成 | 影响 |
| --- | --- | --- |
| P4c 崩溃排查 | 已补齐（2026-12-06）：「结束排查」「从头开始」接入撤销；组内继续排查 UI 走查通过 | 已关闭 |
| P4d 命令面板 | 已补齐（2026-12-06）：空查询最近使用、设置项跳转+闪烁、模组跳转清筛选+闪烁、Ctrl+P showPicker 均已接通 | 已关闭 |
| P4e 拖入导入 | 已补齐（2026-12-06）：识别可取消、insertAfter、加入播放集与撤销、去订阅/查看链接、存档定位均已接通 | 已关闭 |
| P4g 首次启动引导 | 已补齐（2026-12-06）：开始使用导入/绑定、二次安装发现与添加、启动区“等待更新”与跳转列表判断、订阅自动加入当前播放集均已接通；Windows 实机引导（含真实 Steam 账户名）已验证 | 已关闭 |
| P5 删除 Paradox | `grep -rniE "pdx|paradox"` 仍有数百行，多为合同 16.3 允许的兼容代码，需逐条在证据里写明理由 | 小（文档） |

## 4. Windows 侧验收（2026-12-06 最终状态）

1. `npm run build`：**已验证**（C# 性能监视器 + Vite 通过）。
2. `npm run test:desktop`：**已验证**，12/12，真实 Steam 握手不 SKIP。
3. `npm run verify:package`：**已验证**，asar 内容（含 `src/features/triage/triage.mjs`、`deps/deps.mjs`、`src/workshop-wait.mjs`）、licenses、监视器哈希与 PE x64、Koffi 全部通过。
4. 桌面集成实机：**已验证**，23/23；会话解锁，真实跳转列表、托盘菜单、三种系统通知 `shown=true`。
5. 界面缩放实机：四档缩放、最小尺寸、无横向滚动**已验证**；**工作区放不下的回落仍未实机验证**——本机工作区放得下 1250×925，`workAreaFallback.triggered=false`。需要换 1024×768 或系统缩放 150% 的 Windows 机器跑 `npm run verify:app-acceptance`。
6. `game-performance.test.cjs` 的 9 项：**已关闭**，`npm test` 1087/1087 全部通过。

**仍无法自动验证的 3 条路径**：① 工作区回落——换机验证；② 真实游戏启动——按合同 1.1 走发版前人工清单（`roadmap-3.md` 2026-12-04 收尾节）；③ 跳转列表系统菜单项显示 `Electron`——产品决策（NSIS 安装版 + AUMID 快捷方式）。另有 Playwright 偶发关闭不返回，已有 `taskkill /T /F` 兜底。

**环境阻断已解除**：第一次运行时验收机上真实 `hoi4.exe`（PID 29880）在运行，导致 `verify:app-acceptance` 2 项失败、6 项未执行；用户关闭游戏后 `tasklist` 复查无 `hoi4.exe` / `IRONCLAD.exe`，2026-12-06 23:38 重跑 **38/38、退出码 0**，`workAreaFallback.triggered=false`（本机放得下最大档，换机场景照旧）。日志 `test-results/roadmap-3/acceptance/logs/verify-app-acceptance-final.log`。

## 5. 记录与提交规范

- 每完成一项，在 `docs/roadmap-3.md` 的「验证记录」追加一段：日期、做了什么、命令输出、失败与修法、仍未通过项。
- 证据放 `test-results/roadmap-3/<阶段>/`（已被 `.gitignore` 忽略，只作本地证据；结论要写进文档）。
- 一个提交只做一件事，提交信息写清「改了什么 / 为什么 / 怎么验证的」。
- 不要靠改断言或删用例来让测试变绿；确需改，写清理由。

## 6. 常用命令

```bash
npm test                      # Node 全量（含 i18n）
node node_modules/vite/bin/vite.js build    # 渲染层构建（macOS 可用）
npm run build                 # 完整构建（需要 Windows）
npm run test:desktop          # Electron 冒烟（需要 Windows 才有真实 Steam 握手）
npm run test:pseudo-ui        # 伪语言零漏翻
npm run test:scale-ui         # 四档缩放
npm run test:dock-ui          # 启动区两段布局
npm run test:mod-menu-ui      # 右键菜单 44 项
TEST_BROWSER_CHANNEL=chrome npm run test:<名称>   # macOS 上跑 UI 脚本
```
