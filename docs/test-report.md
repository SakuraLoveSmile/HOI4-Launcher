# Roadmap 3 最终验收报告（Windows）

- 日期：2026-12-06
- 构建：`main` @ `1c65db6`（验收范围 `190949d..HEAD`，17 个提交），版本 0.41.0；验收文档提交 `0399133`
- 范围：P4g、P5、P4c/P4d/P4e 尾巴、独立评审 P1/P2/P3 修复；只做验收，不改产品代码与测试
- 证据目录：[`test-results/roadmap-3/acceptance/`](../test-results/roadmap-3/acceptance/)（汇总：[`acceptance-summary.json`](../test-results/roadmap-3/acceptance/acceptance-summary.json)）

## 结论

**有阻断（环境阻断，不是本轮代码回归）**。

- P1 四项、P2 十项、P3 五项复核全部通过；环境命令、打包、桌面集成和 24 个 UI 脚本全部通过。
- 唯一阻断：验收机上真实 `hoi4.exe`（PID 29880，`D:\Steam\steamapps\common\Hearts of Iron IV\hoi4.exe`，12:44 启动，不是本轮启动）正在运行，启动器显示「游戏运行中」。因此 `verify:app-acceptance` 已执行 33 项中 31 通过、2 失败，同块后续 6 项未执行。
- 解除方式：关闭 Hearts of Iron IV，重跑 `npm run verify:app-acceptance`（上一轮完整运行为 38/38）。

## 环境命令

| 命令 | 结果 |
| --- | --- |
| `npm test` | 通过：1087/1087，0 失败、0 取消、0 跳过 |
| `node node_modules/vite/bin/vite.js build` | 通过 |
| `npm run build` | 通过（C# 性能监视器 + Vite）；仅有 `App.jsx` 重复键 `state` 的既有警告（`190949d` 已存在） |
| `npm run test:desktop` | 通过：12/12，0 SKIP；真实 Steam 握手账户「上杉九月」 |
| `npm run package` | 第一次 `EPERM`：4 个 2026-12-04 遗留的 `IRONCLAD.exe` 占用 `win-unpacked`；结束后重试通过 |
| `npm run verify:package` | 通过：84 个文件一致；licenses、性能监视器哈希/PE x64、Koffi 全过；产物 115,385,243 B，SHA-256 `a79096a6…72aa`（`sha256sum` 复核一致） |
| `npm run verify:desktop-integration` | 通过：23/23；会话解锁，真实 Tray/Menu/Notification，三种通知 `shown=true` |
| `npm run verify:app-acceptance` | **2 失败 / 6 未执行**，均由外部真实游戏占用导致，见下 |

原始日志：`logs/npm-test.log`、`logs/vite-build.log`、`logs/npm-build.log`、`logs/test-desktop.log`、`logs/npm-package.log`、`logs/npm-package-retry.log`、`logs/verify-package.log`、`logs/verify-desktop-integration.log`、`logs/verify-app-acceptance.log`（均在证据目录）。

## UI 脚本

全部退出码 0：onboarding 26、palette 27、drop-import 27、triage 17、dock 7、workshop 95、diagnostics 通过、i18n 通过、shell 37、undo 11、mod-menu 42、pseudo 0 漏翻、scale 14、ui 64；夹具 coverage 17、instances 21、updates 28、projects 17、thumbnails 通过、performance-comparison 18、performance 28、playsets 50、snapshots 12、steam-missing 通过。

关键输出：

- `test:onboarding-ui`：PASS「changing the game directory refreshes…」「choosing a directory refreshes…」「connecting Steam refreshes…」。
- `test:dock-ui`：zh-hans、de、ru、pseudo 的 Ctrl+P 均聚焦播放集下拉；等待更新显示「1 个模组正在更新（42%）」、按钮禁用、「仍然启动」存在（[截图](../test-results/roadmap-3/acceptance/screenshots/dock-waiting.png)）。
- 英文界面 8 个 `GAME_OPTION_LABELS` 实测为 `Display mode / Monitor / VSync / Fullscreen resolution / Window resolution / Refresh rate / Renderer / Game language`（[截图](../test-results/roadmap-3/acceptance/screenshots/english-labels.png)）。

## 评审 P1 修复复核

1. `app-keys.cjs`、`api-keys.cjs` 输出为空（调用不存在的方法/接口）。
2. `undo-probe.mjs` 撤销 `newer-playset` 后保留 `older-dlc`。
3. 打包 asar **实际列表**（4,587 项）含 `/src/features/triage/triage.mjs`、`/src/features/deps/deps.mjs`、`/src/workshop-wait.mjs`（[asar-listing.json](../test-results/roadmap-3/acceptance/logs/asar-listing.json)）。
4. 真实主进程 + 真实 Steam：引导第 2 步显示「已登录 上杉九月…」，不是 `[object Object]`（[截图](../test-results/roadmap-3/acceptance/screenshots/onboarding-step-2-steam.png)）。
5. 英文标签 8/8 非中文。
6. Ctrl+P 中/德界面可聚焦；等待更新文案与「仍然启动」符合要求。

## 失败、阻断与未验证

| 项 | 状态 | 原因 / 路径 |
| --- | --- | --- |
| `verify:app-acceptance`：跳转启动崩溃记录 | 失败（环境） | 真实 `hoi4.exe` 已运行，启动被拒，记录为 null |
| `verify:app-acceptance`：端到端托盘检查 | 失败（环境） | 概览永远不会出现「游戏已就绪」（60s 超时），后续 6 项未执行 |
| 工作区缩放回落 | 未验证 | 本机 1920×1032 放得下 1250×925，`workAreaFallback.triggered=false`；需换 1024×768 / 150% 机器 |
| 真实游戏启动 | 不做自动化 | 合同 1.1；桩 `hoi4.exe` 已覆盖启动/托盘/退出 |
| `test:workflows-desktop`、`test:projects-desktop` | 既有失败 | `190949d` 已失败（旧 `.compact-home-card` 断言/缺假 IPC），非本轮回归，未重跑 |
| 跳转列表系统菜单项显示 `Electron` | 产品决策 | 便携版无 AUMID 快捷方式，功能不受影响 |
| 打包产物实跑 | 人工 | `verify-package` 不执行产物（`portableExecuted:false`） |

## 剩余风险

1. 关闭游戏后必须重跑 `verify:app-acceptance`，确认 38/38；本轮不能把该命令记为通过。
2. 工作区回落仍需换机实机验证。
3. 重复键 `state` 的构建警告是既有问题，建议后续清理，但不影响本轮。
4. 本地 `main` 比 `origin/main` 领先 35 个代码提交（另有本次验收文档提交），尚未推送。

## 证据

- 汇总：[acceptance-summary.json](../test-results/roadmap-3/acceptance/acceptance-summary.json)
- 打包：[package-verification.json](../test-results/roadmap-3/acceptance/package-verification.json)
- 真实应用：[app-acceptance-report.json](../test-results/roadmap-3/acceptance/app-acceptance-report.json)
- 桌面集成：[desktop-integration-report.json](../test-results/roadmap-3/acceptance/desktop-integration-report.json)
- 外部游戏阻断证据：[probe-external-game-blocker.json](../test-results/roadmap-3/acceptance/logs/probe-external-game-blocker.json)、[截图](../test-results/roadmap-3/acceptance/screenshots/external-game-blocker.png)
