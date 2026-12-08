# 模组仓库与免客户端下载（设计）

2026-12-07。本轮把“本地二改项目”扩展成**模组仓库**，并给工坊模组加一条**不需要 Steam 客户端**的下载路径。设计依据是当天的协议实测（见第 2 节）和用户确认的三项决定（见第 1 节）。它取代 [无 Steam 依赖的创意工坊下载（方案）](workshop-offline-download.md) 中“匿名下载”的路线：匿名已实测不可行。

## 1. 已定事项（2026-12-07 用户确认）

| 编号 | 问题                    | 决定                                                                                                                                                              |
| ---- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1   | 模组仓库怎么做          | 在二改项目上扩展：仓库是用户指定的一个文件夹，子目录用模组名；模组管理里可以批量“收入仓库”，播放集自动换成仓库版本；作者更新仍走三方合并，但不再依赖 Steam 客户端 |
| R2   | 不开 Steam 客户端怎么下 | 先测匿名，不行就用用户自己的账号。匿名已实测不行，所以用用户自己的 Steam 账号登录，直接从 Steam CDN 下载                                                          |
| R3   | 下载内容放哪            | 启动器自己的下载库：和工坊目录一样只读、可以直接更新；想改哪个再“收入仓库”                                                                                        |

沿用的默认（与旧方案的 Q4/Q5 建议一致）：下载功能不设总开关，第一次登录时说明它做什么；作者更新**只提示、手动确认**，不在后台自动下载。

## 2. 实测证据（2026-12-07，macOS，国内网络 + 本地代理）

测试物品 3366697523（帝国雄心 EXAI，5,588,311 字节），对照物品为允许匿名的 CS:GO 专用服务器（App 740）。所用库：`steam-user` 5.3.0、`steam-session` 1.9.4（均为 MIT）。

| 项目                             | 结果                                                                                                                                                            |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 匿名登录                         | 成功（只在 443 端口的 WebSocket 服务器上成功，见下）                                                                                                            |
| 匿名：对照组 740/740 清单        | 请求码 0.5 s、清单 4.4 s，304 个文件。证明代码路径正确                                                                                                          |
| 匿名：钢四工坊清单请求码         | `AccessDenied`（eresult 15）                                                                                                                                    |
| 匿名：钢四 depot 394360 解密密钥 | `AccessDenied`（eresult 15）                                                                                                                                    |
| 钢四工坊 depot                   | App 信息 `depots.workshopdepot = 394360`，清单 GID 即 `GetPublishedFileDetails` 的 `hcontent_file`                                                              |
| 连接端口                         | 27017–27025 端口的 TLS/TCP 连接被重置或超时；只有 `:443` 的 WebSocket 服务器可用。`steam-user` 需开 `webCompatibilityMode`                                      |
| 扫码登录传输                     | `steam-session` 对 SteamClient 平台默认走 CM WebSocket，连接慢时重连会抛空指针退出进程；改走 `IAuthenticationService` 的 HTTPS 接口（`WebApiTransport`）后稳定  |
| 扫码登录                         | 手机能扫到码，但 Steam 把登录识别为**新加坡**（代理出口），而手机在国内，被手机端异地风控拦截，返回 `FileNotFound`（eresult 9）。改为直连后本机完全连不上 Steam |
| 账号密码 + 手机令牌码            | 提交后 3.5 s 完成验证（临时会话 `ESessionPersistence.Ephemeral`）                                                                                               |
| 已登录：清单请求码 / 解密密钥    | 0.6 s / 0.7 s 成功                                                                                                                                              |
| 已登录：CDN 服务器               | 新加坡与香港的 SteamCache 节点（cell 35），均要求 HTTPS                                                                                                         |
| 已登录：清单与分块               | 清单 3.4 s：182 个文件、182 个分块、5,588,311 字节；逐块与逐文件 SHA-1 全部通过，`descriptor.mod` 完整                                                          |
| 速度                             | 168 s，约 0.03 MB/s：测试脚本逐块串行请求，每块一次往返，耗时在延迟上。产品必须并发并复用连接                                                                   |
| `steam-user` 自带的 CDN 下载     | 直接用 Node `http(s)`，**不走代理**。产品自己实现分块下载                                                                                                       |

结论：

1. 免客户端下载可行，前提是用用户自己的、拥有钢四的账号登录。
2. 登录是整条链路里最脆弱的一环：开代理或加速器的玩家扫码时，大概率会被异地风控拦下。所以必须同时提供“账号密码 + 令牌码”，并在登录前写明 Steam 看到的地点。
3. 登录一次即可长期使用：持久化的刷新令牌（约 200 天）加密保存在本机，之后不再需要手机确认。

## 3. 总体结构

```text
渲染器：发现模组（登录 / 链接下载 / 下载库）   模组管理（收入仓库）   本地项目→模组仓库   设置（位置 / 网络）
   │ IPC  direct:*                                 │ IPC  projects:*                          │
   ▼                                               ▼                                          ▼
主进程 electron/workshop-direct.cjs  ───────────── mod-projects.cjs / mod-project-upstream.cjs（仓库根、来源改走下载库）
   │  账号令牌（safeStorage）、下载库索引、任务队列、更新检查、代理解析
   ▼ utilityProcess 消息
electron/workshop-direct-worker.cjs   （steam-user + steam-session：登录、清单请求码、解密密钥、CDN 分块）
   │
   ▼
<下载库>/394360/<物品ID>/            launcher-service.cjs 扫描时作为一个工坊内容根（来源标记 library）
```

- **后台进程**：分块的解密与解压（AES + LZMA/Zstd/ZIP）在大模组上很耗 CPU，放进独立的 `utilityProcess`，主进程只做调度。与现有 `steam-worker` 一样走消息协议，进程退出时所有请求立即失败。
- **代理**：主进程用 `session.resolveProxy("https://api.steampowered.com")` 解析系统代理（PAC 也能解析），把结果交给后台进程；设置里可以改成“不使用代理”或“手动填写”。Steam 连接只用 443 端口。
- **不依赖 Steam 客户端**：新路径不加载 `steamworks.js`，Steam 客户端在不在都能用；现有“连接 Steam”路径保持不变。
- **模块分工**：`workshop-direct.cjs`（主进程：账号令牌、下载库、任务队列、网络设置）；`workshop-direct-client.cjs` 与 `workshop-direct-worker.cjs`（后台进程的启动与消息协议）；`workshop-direct-engine.cjs`（登录、清单请求码、解密密钥、CDN 主机轮换）；`workshop-depot.cjs`（清单解析、路径检查、分块解密与解压）；`workshop-http.cjs`（HTTP(S) 请求与代理隧道）。

## 4. 账号与登录

- 两种登录方式：**扫码**（Steam 手机 App）和**账号密码 + 令牌码**（手机令牌的 5 位码，或邮箱验证码）。都用 `EAuthTokenPlatformType.SteamClient`，经 HTTPS 接口完成。
- 登录前先匿名连接一次，读取 Steam 识别的国家/地区（`ip_country_code`），在登录框里提示：“Steam 会把这次登录识别为来自新加坡；如果你不在那里，手机 App 可能拦截扫码，请改用令牌码登录。”
- 手机端拒绝或拦截（`FileNotFound`）时，给出原因和下一步，不只显示错误码。
- 只保存刷新令牌：用 Electron `safeStorage` 加密后写入 `<启动器数据>/workshop-direct/account.json`（Windows 上即 DPAPI）。系统不支持加密存储时不落盘，只在本次运行内有效，并说明原因。账号密码与验证码只在登录过程中留在内存里，不写日志、不落盘。
- 退出登录：删除本地令牌并断开会话。
- 机器名显示为 `IRONCLAD`，用户能在 Steam 的“已授权设备”里认出并撤销。

## 5. 下载库

### 5.1 存储

| 内容     | 位置                                       | 说明                                                                              |
| -------- | ------------------------------------------ | --------------------------------------------------------------------------------- |
| 模组内容 | `<下载库>/394360/<物品ID>/`                | 与工坊目录结构一致，`descriptor.mod` 原样保留（含 `remote_file_id`）              |
| 索引     | `<下载库>/index.json`                      | 每项：标题、清单 GID、`time_updated`、字节数、文件数、下载时间、校验时间          |
| 暂存     | `<下载库>/.staging/<物品ID>-<任务ID>/`     | 全部分块与文件通过校验后，原子改名为正式目录；旧版本先改名为 `.previous-*` 再删除 |
| 配置     | `<启动器数据>/workshop-direct/config.json` | 下载库位置、代理方式                                                              |

默认位置是 `<启动器数据>/workshop-library`，可以在设置里换到其他盘。换位置只影响以后的下载，已有内容需要用户自己移动（v1 不做自动迁移）。

### 5.2 下载过程

1. `GetPublishedFileDetails`（Web API，无需凭据）取得标题、`consumer_app_id`、`hcontent_file`、`file_size`、`time_updated`、可见性；不是钢四（394360）的物品、合集、非公开或已封禁的物品一律拒绝。合集展开为成员列表，由用户确认后逐个下载。
2. 已登录会话取得清单请求码与 depot 394360 的解密密钥，从 CDN 下载清单，必要时解密文件名。
3. 路径检查：拒绝绝对路径、`..`、Windows 设备名、末尾空格或点、符号链接条目，以及大小写折叠后冲突的路径；单项上限 16 GiB、200,000 个文件。
4. 分块并发（默认 8，可在 2–16 之间调整），复用连接；每块独立校验 SHA-1，失败只重试该块（3 次，换 CDN 主机）；每个文件组装后再校验文件 SHA-1。
5. 磁盘余量不足（< 清单大小 × 1.1 + 64 MiB）时，下载前直接拒绝，并说明需要多少空间。
6. 任务支持取消；取消或失败时删除暂存目录，正式目录不受影响。v1 不做跨重启续传。

### 5.3 与扫描、启动的对接

- `launcher-service` 把 `<下载库>/394360` 当作一个工坊内容根扫描，条目仍是 `workshop:<ID>`，额外带 `origin: "library"`。播放集、快照、覆盖检查的语义不变。
- 同一 ID 同时存在于 Steam 工坊目录和下载库时，**下载库优先**：这是用户在启动器里主动下载的版本。界面标注“下载库”，同时说明 Steam 里也有一份。
- 启动沿用现有的 `ironclad_ugc_<ID>.mod` 生成逻辑，`path=` 指向下载库目录。
- 启动前的“等待创意工坊更新完成”只检查来自 Steam 的条目，下载库条目不受 Steam 下载状态影响。

### 5.4 更新

- “检查更新”批量调用 `GetPublishedFileDetails`，比较 `time_updated` 与 `hcontent_file`；有更新只提示，用户确认后按新清单重新下载并原子替换。
- 收进仓库的模组不直接被替换：作者更新会成为二改项目的“上游候选”，走现有的三方合并（见第 6.4 节）。

## 6. 模组仓库（扩展二改项目）

### 6.1 仓库位置

- 仓库根由用户指定：第一次“收入仓库”时选择，之后可以在模组仓库页面或“设置 · 存储”里更改或不再使用。配置保存在 `<启动器数据>/mod-projects/repository.json`，其中 `roots` 记录用过的仓库位置：回收区只把项目放回这些位置或游戏用户目录。
- 位置限制：必须是已存在、可写的普通文件夹；不能是磁盘根目录，不能在 Steam 的文件夹或启动器数据目录里，也不能和下载库重合（两边互相检查）。本地项目正在处理文件时不能更换位置。
- 项目记录新增可选字段 `workPath`（绝对路径）。设置了仓库根以后，新建的项目工作区放在 `<仓库根>/<模组名>/`；旧项目保持原来的 `<游戏用户目录>/mod/ironclad_project_<uuid>/`，不自动搬动。
- 文件夹名由模组名生成：去掉 Windows 不允许的字符、保留字、末尾的点和空格，最长 80 个字符；重名时加 ` (2)`、` (3)`。
- 注册文件仍是 `<游戏用户目录>/mod/ironclad_project_<uuid>.mod`，`path=` 写绝对路径，模组 ID 不变（`local:ironclad_project_<uuid>.mod`），播放集固定版本、快照等逻辑都不受影响。
- 替换工作区（应用候选、恢复检查点等）时，暂存与旧版本目录放在 `<仓库根>/.ironclad/<项目ID>/pending-<事务ID>` 与 `previous-<事务ID>`：与工作区同盘，替换只需改名，仓库文件夹里列出的仍然只有模组。旧位置的项目照旧使用同级的 `.pending-*` 与 `.previous-*`。
- 删除仓库里的项目时，工作区移入游戏用户目录下的回收区 `ironclad-mod-trash/`，跨盘时改为“复制并校验后删除”；恢复时同样先复制、再核对两边内容，不一致就保持回收项原样。

### 6.2 收入仓库

- 模组管理工具栏的“收入仓库”打开选择框：当前播放集里的模组排在前面，可以搜索、全选，一次收入多个；单个模组的右键菜单也有同一入口。可收入的来源有三种：下载库、Steam 工坊目录、本地模组（Paradox Mods 不支持）。还没有选仓库位置时，先让用户选择。
- 来源是下载库时，内容已按清单逐文件校验，直接作为**已知原版基线**；来源是 Steam 工坊目录时，沿用现有规则（需要 Steam 客户端确认没有在更新，否则按“未知基线”收入）；本地模组按未知基线收入。
- 收入后自动在当前播放集里把原版换成仓库版本，位置与启用状态不变（复用现有“使用项目”的替换逻辑）。
- 多个模组逐个处理，单个失败不影响其余，结束后汇总结果。

### 6.3 编辑

仓库就是普通文件夹，可以直接用任何编辑器或 Git 管理。启动器的“打开工作区”打开对应子目录；命名检查点、恢复、导出备份照旧。

### 6.4 跟进作者更新（不依赖 Steam 客户端）

- 上游为工坊物品的项目：检查更新时，已登录则用 `GetPublishedFileDetails` 比较 `time_updated`；获取候选时，先把下载库里对应物品更新到最新清单，再从下载库目录抓取候选快照。
- 已登录启动器下载时优先走下载库；未登录但 Steam 客户端已连接时，沿用原来的 Steam 路径；两者都没有时，提示先登录。
- 抓取候选前后核对下载库索引里的清单 GID，期间被替换则停止，与原来核对 Steam 安装状态的规则相同。

## 7. 界面

| 位置         | 变化                                                                                                                                                        |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 发现模组     | 顶部新增“启动器下载”面板：账号状态与登录 / 退出；粘贴工坊链接或 ID 下载；下载队列（阶段、百分比、速度、取消）；下载库列表（检查更新、更新、移除、收入仓库） |
| 模组管理     | 来源标签新增“下载库”“模组仓库”；工具栏新增“收入仓库”（选择框，可搜索、全选）；右键菜单新增“收入仓库”                                                        |
| 模组仓库     | 原“本地项目”：导航与页面标题改为“模组仓库”；顶部显示仓库位置，可打开文件夹、选择或更改位置；找不到文件夹时提示重新连接磁盘或另选位置                        |
| 设置 · 存储  | 新增“模组仓库与下载库”卡片：仓库位置（选择、更改、打开、不再使用）；下载库位置（模组数与占用空间，打开、更改、恢复默认位置）                                |
| 设置 · Steam | 新增“启动器下载”卡片：账号（登录 / 退出）；网络（跟随系统代理 / 不使用代理 / 手动设置代理，只支持 HTTP 代理）；同时下载的分块数（2–16）                     |

所有新文案进入 12 种界面语言（`tests/i18n.test.cjs` 强制检查），主进程返回的错误也有对应条目。包了一层原因的下载错误（如“分块下载失败：等待 … 响应超时。”）带诊断结构，从后台进程一路传到下载面板，内外两层都能翻译。

## 8. 安全与边界

- 下载内容是不可信输入：只写下载库目录，不执行任何下载内容，路径与大小规则见 5.2。
- 凭据：密码、验证码、令牌不进日志、诊断包和错误信息；后台进程的 stdout/stderr 不收集。
- 只读写用户自己有权访问的内容：只下载公开、属于钢四的工坊物品，不涉及付费内容或 DLC。
- Steam 协议可能变化：失败时给出“哪一步失败”（登录、清单、密钥、CDN）和可执行建议，不自动大量重试。错误文字不含请求地址（地址里有清单请求码）：HTTP 错误只写服务器主机名和状态码。

## 9. 非目标

- 不写 Steam 的工坊目录和 `appworkshop_394360.acf`，不改 Steam 订阅。
- v1 不做跨重启续传、不做下载库自动迁移、不做后台自动更新。
- 发现页的免客户端浏览（已登录会话调用 `PublishedFile.QueryFiles`）放在下一阶段，见第 10 节。

## 10. 阶段

| 阶段 | 内容                                                                                              |
| ---- | ------------------------------------------------------------------------------------------------- |
| M1   | 下载核心：后台进程、登录（两种方式）、令牌保存、清单与分块、校验、暂存、下载库索引、IPC、单元测试 |
| M2   | 下载库接入扫描与启动，发现页“启动器下载”面板，设置（位置、网络），多语言，界面测试                |
| M3   | 模组仓库：仓库根、可读文件夹名、批量收入仓库与播放集替换、上游改走下载库，多语言与测试            |
| M4   | 免客户端浏览：已登录会话查询工坊目录，发现页在没有 Steam 客户端时也能浏览                         |
| M5   | README、CONTRACT 与打包校验同步，Windows 真实验收                                                 |

## 11. 后续阶段可执行计划（M4 / M5）

供后续 Harness 或维护者直接接手未完成的 M4 与 M5。M1–M3 已完成（见文末「验证记录」），不得回退既有行为。

### 11.1 M4：免客户端浏览（可执行规格）

#### 1) 硬性约束

- **不修改第三方依赖**：`node_modules/steam-user`（5.3.0）与 `node_modules/steam-session`（1.9.4）必须保持未修改（`licenses/README.md` 与 `scripts/verify-package.cjs` 核验两者一致）。
- **不依赖 Steam 客户端**：不加载 `steamworks.js`；只查询公开、消费应用为 `394360`（HOI4）的工坊物品。
- **不破坏现有 Steam 在线浏览**：已连接 Steam 客户端时的 `steam:browse`、订阅状态、订阅/取消订阅及原生排序保持不变。
- **脱敏边界**：延续第 8 节，错误信息、日志与返回给渲染层的结构中不得出现刷新令牌、`access_token` 或带凭据的完整 URL；HTTP 失败只保留服务器主机名与状态码及诊断结构。

#### 2) 第 0 步：协议与枚举实测（编码前必做）

编码前先用已登录的测试脚本做只读实测（不订阅、不修改本地库），确认以下两项并把结论回写到本节或「验证记录」：

1. **调用路径选型（二选一）**：
   - 现状：`steam-user` 5.3.0 的 `components/03-messages.js` 仅预注册了 `PublishedFile.GetDetails#1`，未包装 `QueryFiles`；但其 `protobufs/steammessages_publishedfile.steamclient.proto` 已包含 `CPublishedFile_QueryFiles_Request` / `CPublishedFile_QueryFiles_Response`，且 `enums/EPublishedFileQueryType.js` 已自带枚举。另一方面，`workshop-direct-engine.cjs` 登录使用的是 `EAuthTokenPlatformType.SteamClient`（`steam-session` 的 `LoginSession.refreshAccessToken()` 若直接走 HTTPS 会对 `SteamClient` 令牌返回 `AccessDenied`，除非通过已认证的 CM 会话）。
   - 实测验证以下哪条路径稳定可用（走当前 `proxyUrl` 与 `:443` WebSocket / HTTPS 代理配置）：
     - **路径 A（CM 协议）**：在 `workshop-direct-engine.cjs` 中用已连接的 `steam-user` 会话，借助其自带 `Schema` 编码 `CPublishedFile_QueryFiles_Request` 并经 CM 发送 `PublishedFile.QueryFiles#1`（`EMsg.ServiceMethodCallFromClient`），不改 `node_modules/steam-user`。
     - **路径 B（Web API）**：经已认证 CM 会话取得可用的 `access_token`（或确认 `IPublishedFileService/QueryFiles/v1/` 所需参数）后，通过 `workshop-http.cjs` 调 `https://api.steampowered.com/IPublishedFileService/QueryFiles/v1/`。
2. **`EPublishedFileQueryType` 与 `src/workshop-filters.json` 的映射核对**：
   - **重要陷阱**：`src/workshop-filters.json` 中 `sorts` 第 3 列存的是 `steamworks.js` 的 `UGCQueryType`（以及 Windows Koffi 原生 `20`/`21`），数值**不同于** `steam-user/enums/EPublishedFileQueryType.js`：
     - `steamworks.js`：`best`→无搜索词 `0` / 有搜索词 `11`，`weekly`/`trending`→`3`，`created`→`1`，`recent`→`19`，`subscriptions`→`12`，`rated`→`0`，`votes`→`10`，`dependencies`→`20`，`collections`→`21`。
     - `EPublishedFileQueryType`：`RankedByVote=0`、`RankedByPublicationDate=1`、`RankedByTrend=3`、`RankedByTotalUniqueSubscriptions=9`、`RankedByVotesUp=11`、`RankedByTextSearch=12`、`RankedByLastUpdatedDate=21`；而 `20` 在 `EPublishedFileQueryType` 中是 `RankedByBanContentCheck`。
   - 实测各排序枚举在 `PublishedFile.QueryFiles` 下的真实表现。若 `dependencies`（常用前置）或 `collections`（热门合集成员）在 `QueryFiles` 中无对应排序支持，在免客户端模式下禁用或隐藏这两个排序项（保留提示），不要传错枚举值。

#### 3) 后端改动（Worker → Engine → Service → Main → Preload）

1. **参数校验与查询映射**（对齐 `electron/steam-workshop.cjs` 的 `request(input)` 与 `browse()` 合同）：
   - 入参白名单：`{ query, sort, page, category, tags, excludedTags, matchAnyTag, trendDays, language, cursor }`，沿用 `src/workshop-filters.json` 的合法集合与长度/非法字符限制（`query` ≤120 字符无控制字符，`page` 为 1–10000 整数，禁止同名标签同时包含和排除）。
   - 查询条件：`appid: 394360`、`numperpage: 50`、`search_text`、`requiredtags`（`[category, ...tags]` 去重）、`excludedtags`、`match_all_tags: !matchAnyTag`、`days`（`weekly` 固定 `7`，`trending` 取 `trendDays`）、`return_tags: true`、`return_metadata: true`、`return_vote_data: true`、`return_short_description: true`、`strip_description_bbcode: true`。
   - 语言筛选（`language !== "all"`）：沿用 `steam-workshop.cjs` 相同策略——提取标题/简介/标签的中文识别启发式为共享纯函数（避免前后端或两处重复），每次请求最多连扫 4 页源页、`15s` 软超时、凑满 50 条或触达上限即停，返回 `{ items, page, totalCount: null, totalPages: null, languageFiltered: true, hasMore, nextCursor }`；未开启语言过滤时返回 `totalCount` 与 `totalPages`。
2. **返回数据清洗与形状**：
   - 过滤掉非 `consumer_appid === 394360`、`banned === true`、或缺少有效 `publishedfileid` 的条目。
   - 字段对齐 `SteamWorkshop` 卡片所需摘要：`id`、`name`（去 HTML/BBCode/控制字符 ≤160 字符，缺省 `Steam 模组 <id>`）、`description`（≤350 字符）、`hasChineseContent`、`previewUrl`（仅允许 `https://` 且主机属于 `steamstatic.com` / `*.steamstatic.com` / `steamusercontent.com` / `*.steamusercontent.com` / `steamuserimages-a.akamaihd.net`，长度 ≤2048）、`updatedAt`（`time_updated`）、`subscriberCount`（`subscriptions` 或 `lifetime_subscriptions`，在 `CONTRACT.md` 写明口径）、`tags`（去重 ≤32 项，每项 ≤80 字符），以及 `fileType`（用于识别合集，见下文界面规则）。
3. **Engine / Worker / Service**：
   - `electron/workshop-direct-engine.cjs` 新增 `browse(options)`；`electron/workshop-direct-worker.cjs` 的 `METHODS` 加入 `"browse"`。
   - `electron/workshop-direct.cjs` 新增 `browse(options)`：通过 `connectAccount()` 确保已登录账户已连接（未登录或令牌已过期抛出 `DIRECT_NOT_SIGNED_IN` / `DIRECT_TOKEN_INVALID`，不回退匿名连接；收到 `token` 事件照常加密刷新落盘；受现有空闲断开计时器 `touch()` 管理）。
4. **IPC 与 Preload**：
   - `electron/main.cjs` 新增 `handle("direct:browse", (options) => workshopDirect.browse(options))`（与 `steam:browse` 同级，不加进轮询型 `passiveChannels`，也不锁写队列）。
   - `electron/preload.cjs` 暴露 `browseDirectWorkshop: (options) => invoke("direct:browse", options)`。

#### 4) 渲染层规则（`DiscoverPage.jsx` / `LauncherDownloads.jsx` / `SteamWorkshop.jsx`）

1. **状态联动**：让 `DiscoverPage.jsx`（或共享读取）把当前 `direct` 账号登录态与下载队列状态同步给 `SteamWorkshop.jsx`，避免在上方 `LauncherDownloads` 登录/退出或入队下载后下方浏览区状态滞后。
2. **浏览数据源切换**：
   - `steam.connected === true`：保持调用 `api.browseWorkshop(...)`，完全走现有 Steam 客户端路径。
   - `!steam.connected` 且 `direct` 已登录（`account && !account.expired`）且存在 `api.browseDirectWorkshop`：解锁搜索框、筛选控件与分页，改调 `api.browseDirectWorkshop(...)`，工具栏旁标明当前为免客户端浏览模式，排序菜单对不支持的枚举给出禁用/提示。
   - 两者均未就绪：保留现有“连接 Steam 客户端”提示，补充说明也可在上方“启动器下载”登录账号后直接浏览。
3. **卡片与详情行为（免客户端浏览时）**：
   - 条目状态由 `state.mods`（`workshop:<id>`，区分 `origin: "library"` / `"steam"`）与 `direct.jobs` 共同推导：显示“在下载库中”“在 Steam 中”“正在下载”“排队中”“未下载”等，不叠加 Steam 订阅态。
   - 主按钮改为调用 `api.downloadDirectItems([item.id])` 加入启动器下载队列（进行中禁用，展示进度或跳至队列）；详情弹窗保留“在浏览器中打开”，隐藏需要 Steam 客户端的“订阅 / 取消订阅”。
   - 若浏览结果含合集（`fileType === 2`），点击操作提示先通过 `lookupDirectItems` 展开成员列表后再下载（不直接把合集 ID 丢给单文件下载）。

#### 5) M4 完成定义与验证门槛

- **文档与多语言**：同步更新 `CONTRACT.md` 与本文件第 10 节及「验证记录」；所有新增界面文案与错误诊断写入 `src/locales/` 全部 12 种语言文件。
- **单元测试**：
  - `tests/workshop-direct-engine.test.cjs`：覆盖 `browse` 参数校验、排序映射、条目清洗、`previewUrl` 白名单、中文过滤多页游标与超时、错误不泄漏令牌/URL。
  - `tests/workshop-direct.test.cjs`：覆盖未登录/过期令牌拒绝、按需连接与刷新令牌持久化。
  - `tests/main-migration.test.cjs`：覆盖 `direct:browse` IPC 转发与参数边界。
- **界面测试**：扩展 `src/preview.js` 与 `scripts/test-workshop-ui.mjs`，增加“未连接 Steam 客户端 + 已登录启动器下载”场景（免客户端浏览加载、筛选与语言分页、点击下载入队，以及 1440×900 / 1000×740 布局无溢出）。
- **门禁命令**（全部通过后才算 M4 完成）：
  - `TMPDIR="$(cd "$TMPDIR" && pwd -P)" node --test tests/*.test.cjs`（macOS 仅允许既有 10 项 Windows 路径/性能监控失败；Windows 上全部通过）
  - `node --test tests/i18n.test.cjs`
  - `node node_modules/vite/bin/vite.js build`
  - `npm run test:workshop-ui`、`npm run test:i18n-ui`、`npm run test:shell-ui`、`npm run test:ui`

---

### 11.2 M5：Windows 打包与真实验收

#### 1) 可自动执行的 Windows 校验（CI / Windows Runner）

在 Windows 环境（关闭干扰进程）依次执行，全部退出码为 0：

1. `npm ci`
2. `npm test`（全量单元测试 0 失败，补齐 macOS 上失败的 10 项 Windows 用例）
3. `npm run package`（无签名环境设置 `CSC_IDENTITY_AUTO_DISCOVERY=false`）
4. `npm run verify:package`（确认打包内 `steam-user`、`steam-session`、`uqr` 及既有原生模块与已安装依赖和许可文本一致）
5. `npm run verify:desktop-integration` 与 `npm run verify:app-acceptance`

#### 2) 必须人工交互完成的真机验收（真实账号，不可由无交互 Harness 替代）

在真实 Windows 机器运行便携版 `IRONCLAD-*-portable.exe`，使用拥有《钢铁雄心 IV》的真实 Steam 账号与手机令牌：

1. **登录与持久化**：测试扫码登录和/或“账号密码 + 令牌码”登录；确认代理地区提示准确、刷新令牌加密写入 `<userData>/workshop-direct/account.json`、重启启动器可自动恢复登录态。
2. **免客户端下载与启动**：退出 Steam 客户端后，输入公开工坊模组与合集链接下载至下载库；核对 `<下载库>/394360/<物品ID>/`、`index.json`、模组管理页“下载库”标签及启用进播放集后正常启动游戏（确认不等待 Steam 下载）。
3. **更新、防冲突与设置**：验证“检查更新”、游戏运行期间阻止替换/删除下载库条目，以及设置页切换代理方式与更改/恢复下载库位置。
4. **模组仓库与上游更新**：在“模组管理 → 收入仓库”批量收入下载库模组与本地模组，确认播放集原地切换为仓库副本且文件夹名可读；验证二改项目上游检查/获取候选走下载库完成更新并可三方合并。
5. **记录收口**：将便携包文件名/SHA-256、`verify:package` 报告摘要及上述人工验收结果回填到「验证记录」并更新第 10 节 M5 状态。

## 验证记录

2026-12-07 至 12-08，macOS，Node 22.23.2，分支 `feat/mod-repository`（基于 `2238e93`）。

### 阶段状态

| 阶段 | 状态                                                                   |
| ---- | ---------------------------------------------------------------------- |
| M1   | 完成                                                                   |
| M2   | 完成                                                                   |
| M3   | 完成                                                                   |
| M4   | 未开始                                                                 |
| M5   | README、CONTRACT、第三方许可与打包核验已同步；Windows 真实验收尚未进行 |

### 单元测试

`TMPDIR="$(cd "$TMPDIR" && pwd -P)" node --test tests/*.test.cjs`（macOS 的 `$TMPDIR` 位于符号链接 `/var` 之下，先解析成真实路径）。

- 共 1156 项（比 HEAD 多 69 项，新增 7 个测试文件）：1130 通过、16 跳过、10 失败。
- 10 项失败与 HEAD 在同一台机器上的失败逐条相同，都是只在 Windows 上成立的测试：游戏性能统计 9 项，`instances:create` 1 项（断言 Windows 路径）。
- 偶发：`running game blocks duplicate launches until the child exits`（`tests/launcher-service.test.cjs`）在一次中间运行里失败，原因是清理临时目录时报 `ENOTEMPTY`。游戏退出后启动记录异步写入，测试结束时的目录清理会和这次写入竞争。这段代码本轮没有改动，最终一轮通过。

### 界面脚本

渲染层用 `node node_modules/vite/bin/vite.js build` 构建（`npm run build` 还要编译只能在 Windows 上构建的性能监视器），脚本以 `TEST_BROWSER_CHANNEL=chrome` 运行（默认用 Edge）。

| 脚本                         | 结果                                                                                                                    |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `test-shell-ui.mjs`          | 37 项通过                                                                                                               |
| `test-ui.mjs`                | 64 项通过。4173 端口被本机其它项目占用，用改到 4199 端口的副本运行                                                      |
| `test-mod-projects-ui.mjs`   | 17 项通过                                                                                                               |
| `test-project-delete-ui.mjs` | 通过                                                                                                                    |
| `test-workshop-ui.mjs`       | 95 项通过                                                                                                               |
| `test-i18n-ui.mjs`           | 通过                                                                                                                    |
| `test-drop-import-ui.mjs`    | 第一次在 “an existing campaign replaces the bind action” 处失败，随后连续两次 27 项全部通过；拖放导入的代码本轮没有改动 |

`test-mod-projects-desktop.cjs` 与 `capture-targets.json` 只把“本地项目”改成了“模组仓库”，没有在本机运行。

顺带修复了发现模组页原有的无限渲染循环（HEAD 上就存在）：`SteamWorkshop` 的 effect 依赖每次渲染都会变的 `perform`，改用 ref 后 3 秒内页面没有任何 DOM 变更。

### 多语言与错误诊断

- 新增 279 条文案，写入英文和另外 10 种语言的目录；`tests/i18n.test.cjs` 通过。
- 嵌套错误的渲染：用界面同样的 `formatDiagnostic` 渲染“分块下载失败：{0}”里套“等待 {0} 响应超时。”的诊断，英、德、日、繁中四种语言内外两层都译出，例如英文为 “Chunk download failed: Timed out waiting for a response from cache1-hkg1.steamcontent.com.”。

### 真实 CDN（产品的请求与解码代码）

2026-12-07，匿名登录，对两个允许匿名访问的 depot 运行产品的 `workshop-http.cjs` 与 `workshop-depot.cjs`。CDN 为新加坡的 SteamCache 节点（HTTPS）：

| depot                     | 清单                                             | 分块                                                                  |
| ------------------------- | ------------------------------------------------ | --------------------------------------------------------------------- |
| App 1007 / depot 1004     | 8 个文件、69 个分块、67,863,136 字节，文件名加密 | 抽取 10 个（Zstd `VSZa` 8 个、LZMA `VZa` 2 个）：解密、解压、校验通过 |
| App 228980 / depot 228981 | 3 个文件、8 个分块、5,884,085 字节               | 8 个（ZIP）全部解密、解压、校验通过                                   |

### 尚未验证

- 在产品里用真实账号（扫码或密码 + 令牌码）端到端下载钢四工坊物品。真实账号登录和下载的协议已在第 2 节用测试脚本验证过，产品内的整条链路需要用户在 Windows 上登录后验收（M5）。
- 打包核验新增的三项依赖检查（steam-user、steam-session、uqr）只用模拟的包目录测过正常与篡改两种情况，没有在本机打真实的 Windows 便携包。
