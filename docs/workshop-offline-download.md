# 无 Steam 依赖的创意工坊下载（方案）

2026-12-06。本文评估在 IRONCLAD 中实现“不启动、不安装 Steam 客户端也能下载 HOI4 创意工坊公开模组”的可行性与实现路线，给出分阶段计划、风险与验收标准。**本文件只是方案：没有新增业务代码，没有修改 README、CONTRACT 或 ROADMAP，也没有改动任何 Steam 目录、账号或订阅。**

## 结论

- 技术可行，且同机已有可核对的参考实现。`D:\Game Tools\LangouLauncher330` 自带 SteamKit2 3.4，用匿名连接直接取 UGC 清单与 CDN 分块，下载完成后写入 `steamapps\workshop\content\394360`（本机该库留有 `.langou-transfer-*` 暂存标记），库内 `appworkshop_394360.acf` 也含逐项 `size/timeupdated/manifest` 记录，全程不需要本机 Steam 客户端。
- 本次以匿名只读请求实测了公开元数据与 CDN 目录接口：物品 ID → 清单 GID、字节数、更新时间可直接取得；CDN 主机列表也可直接取得。但清单正文必须带 Steam 客户端协议发放的 request code，不带 code 的清单请求返回 401。
- 因此最小可行实现不是“纯 HTTP 抓取”，而是“自带匿名 Steam 连接的下载核心 + 启动器侧登记”。推荐 .NET sidecar（SteamKit2）路线，先用 P0 验证匿名权限边界，再做“独立缓存 + 启动器自有 descriptor”的闭环，默认不写 Steam 库、不碰 acf。
- 按现有质量门槛估算，单人完成 P0–P5 约 3–4 周；包体会增加约 20–70 MB（取决于 .NET 运行时方案）。是否值得做、按哪条路线做，取决于文末「待决问题」的五项决定。

## 1. 目标与非目标

### 目标

| 编号 | 目标                                                                                         |
| ---- | -------------------------------------------------------------------------------------------- |
| G1   | Steam 未运行、未安装或未登录时，仍能按工坊物品 ID/链接下载 HOI4（App ID 394360）公开模组内容 |
| G2   | 下载结果能加入播放集、被现有扫描识别、被启动器正常启用启动；版本隔离实例共享同一份缓存       |
| G3   | 下载过程可控：进度、速度、暂停/继续、取消、失败原因、断点与完整性校验                        |
| G4   | 不改变现有 Steam 在线路径的默认行为与安全边界；离线能力默认关闭，由用户显式开启              |

### 非目标

| 编号 | 非目标                                                                          |
| ---- | ------------------------------------------------------------------------------- |
| N1   | 下载需要所有权或付费的内容（游戏本体、DLC、付费模组），或绕过任何付费校验       |
| N2   | 访问隐藏、私有、仅好友可见的工坊物品                                            |
| N3   | 上传、发布、订阅、评分、收藏等任何写操作                                        |
| N4   | 让 Steam 客户端把这些物品当作“已订阅且已安装”（v1 不写 acf，见第 8 节）         |
| N5   | 复刻 Steam 工坊的目录浏览、搜索、分类与排序（公开搜索接口需要 API key，见 3.2） |

## 2. 现状与约束

IRONCLAD 的工坊能力全部经由 Steam 客户端：

- [README.md](../README.md) 第 3 行说明 Steam 功能使用独立后台进程中的 `steamworks.js`；第 47 行的启动步骤要求“保持 Steam 运行”。
- [electron/steam-worker.cjs](../electron/steam-worker.cjs) 只在用户点击“连接 Steam”后启动，方法集合为 `connect/getState/browse/getItem/subscribe/unsubscribe/download/repairItem/validatePublishTarget/startPublish/getPublishStatus`。
- [electron/steam-workshop.cjs](../electron/steam-workshop.cjs) 的浏览、详情、订阅与下载都调用注入的 SDK 客户端；[CONTRACT.md](../CONTRACT.md) 第 346 行明确“只有 connect 初始化 App ID 394360”。
- 本地扫描在 [electron/launcher-service.cjs](../electron/launcher-service.cjs) 第 908–1004 行遍历各 Steam 库的 `steamapps/workshop/content/394360`，只认带 `descriptor.mod` 的目录；启动时第 1739–1776 行为启用的工坊模组写 `ironclad_ugc_<id>.mod` 到用户模组目录。
- 缺失补齐流程见 [Steam 预设缺失模组补齐](steam-missing-mods.md)，订阅与下载请求同样经 SDK，且明确“SDK 回执不等于文件到位”。

这些约束带来两个直接结论：

1. 工坊内容目前只存在于 Steam 库目录，Steam 不在时既不能下载，也不能从启动器内新增。
2. 启动路径本身并不依赖 Steam 订阅表：启动器会把启用模组的 descriptor 路径写进 `load` 文件，模组内容只要在磁盘上、descriptor 可读即可加载（第 1739–1776 行）。这为“启动器自有缓存 + 自有 descriptor”提供了现成通道。

## 3. 参考实现与协议证据

### 3.1 同机参考实现（只读静态证据）

| 证据              | 位置                                                                 | 说明                                                                                                                          |
| ----------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| 内置 Steam 协议库 | `D:\Game Tools\LangouLauncher330\runtime\lib\workshop\SteamKit2.dll` | 7,098,368 字节，`SteamKit2, Version=3.4.0.0`，含 `LogOnAnonymous`、`SteamContent`、`CDN.Client`                               |
| protobuf 运行时   | 同目录 `protobuf-net.dll`                                            | 299,008 字节，SteamKit2 依赖                                                                                                  |
| 下载阶段日志      | `data\diagnostics\workshop-download-errors.log`                      | `manifestDownloadMs`、`fetchingKeys`、`slowChunk`，字段含 `expectedAppId:394360`、`cdnHost:xz.pphimalayanrt.com`、并发 43–128 |
| 清单缓存          | `data\content-cache\hoi4\backup-394360\*.manifest`                   | 62 个 `<depot>_<manifest>.manifest`，文件名与 ACF 的 depot/manifest 对应                                                      |
| 落盘结果          | `D:\Steam\steamapps\workshop\content\394360`                         | 390 个条目；`appworkshop_394360.acf`（130,992 字节）含逐项 `size/timeupdated/manifest`，`SizeOnDisk` 为 178,442,877,479       |
| 库位置配置        | `data\game-library.json`、`data\mod-download-locations.json`         | 指向 `D:\Steam`，下载位置为 `workshop`                                                                                        |
| 使用说明          | `说明.txt` 第 3 条                                                   | 其定位允许不依赖 Steam 客户端运行（DLC 补丁与局域网路径），与工坊下载属同一设计取向                                           |

结论：该启动器的“免 Steam”不是代理或网页抓取，而是自带 Steam 客户端协议栈（SteamKit2 匿名登录）+ SteamPipe CDN 分块下载，并维护 Steam 的工坊目录。ACF 中的条目与其下载结果一致，但写入时机未逐条核对，本文不据此断言全部记录都由它写入。

### 3.2 本次匿名只读实测（2026-12-06）

以下请求均不带账号、不带 API key，只读取公开数据：

| 步骤            | 请求                                                                                                                        | 结果                                                                                                                                                                                       |
| --------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 物品元数据      | `POST https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/`，表单 `itemcount`/`publishedfileids[i]` | HTTP 200。物品 820260968：`hcontent_file=5733458096425594575`、`file_size=1373941657`、`time_updated=1795389907`；物品 3366697523：`hcontent_file=208074724034054055`、`file_size=5588311` |
| CDN 目录        | `GET https://api.steampowered.com/IContentServerDirectoryService/GetServersForSteamPipe/v1/?cell_id=0&max_servers=8`        | HTTP 200。返回 `SteamCache` 主机（`cache*-hkg1/tyo3.steamcontent.com`、`steampipe.akamaized.net` 等），`https_support=mandatory`                                                           |
| 清单（无 code） | `GET https://cache1-hkg1.steamcontent.com/depot/394360/manifest/208074724034054055/0`                                       | HTTP 401                                                                                                                                                                                   |
| 清单（无 code） | 同上，去掉尾部 `/0`                                                                                                         | HTTP 404                                                                                                                                                                                   |
| 分块路径探测    | `GET .../depot/394360/chunk/000...0`（40 个 0）                                                                             | HTTP 404；仅凭假哈希无法判断是“哈希不存在”还是需要额外凭据，留待 P0 实测                                                                                                                   |
| UGC 路径        | `GET .../ugc/208074724034054055`                                                                                            | HTTP 403                                                                                                                                                                                   |
| 工坊搜索        | `GET https://api.steampowered.com/IPublishedFileService/QueryFiles/v1/?query_type=1&appid=394360`                           | HTTP 403，响应明确要求 `key=` 参数                                                                                                                                                         |
| 合集详情        | `POST https://api.steampowered.com/ISteamRemoteStorage/GetCollectionDetails/v1/`                                            | HTTP 200；对非合集物品返回 `result=9`，接口本身可匿名调用                                                                                                                                  |

由此可以确定：

- 元数据（标题、清单 GID、字节数、更新时间、可见性）不需要任何凭据；
- CDN 主机列表不需要凭据；
- 清单正文必须经 Steam 客户端协议取得 request code，单靠 HTTP 接口拿不到（401）；分块是否另需 token 取决于 P0 的 V3；
- 工坊目录搜索需要 API key（或自建后端），因此 v1 不以“完整目录浏览”为前提。

### 3.3 下载协议流程（SteamKit2 3.4 API，反射确认）

以下签名取自本机 `SteamKit2.dll` 的公开类型，未做行为实测：

```text
SteamKit2.SteamUser.LogOnAnonymous()
SteamKit2.SteamContent.GetManifestRequestCode(uint depotId, uint appId, ulong manifestId, string branch, string branchPasswordHash)
SteamKit2.SteamContent.GetServersForSteamPipe(ulong? cellId, uint? maxNumServers)
SteamKit2.SteamContent.GetCDNAuthToken(uint app, uint depot, string host_name)
SteamKit2.CDN.Client(SteamClient)
SteamKit2.CDN.Client.DownloadManifestAsync(uint depotId, ulong manifestId, ulong manifestRequestCode, CDN.Server server, byte[] depotKey, CDN.Server proxyServer, string cdnAuthToken)
SteamKit2.CDN.Client.DownloadDepotChunkAsync(uint depotId, DepotManifest.ChunkData chunk, CDN.Server server, byte[] destination, byte[] depotKey, CDN.Server proxyServer, string cdnAuthToken)
```

`DownloadManifestAsync` 返回 `SteamKit2.DepotManifest`，其公开成员为：

| 类型                      | 成员                                                                                                                                            |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `DepotManifest`           | `Files`（`FileData` 列表）、`DepotID`、`ManifestGID`、`CreationTime`、`TotalUncompressedSize`、`FilenamesEncrypted`、`DecryptFilenames(byte[])` |
| `DepotManifest.FileData`  | `FileName`、`TotalSize`、`FileHash`、`Flags`、`Chunks`、`LinkTarget`                                                                            |
| `DepotManifest.ChunkData` | `ChunkID`、`Checksum`、`Offset`、`CompressedLength`、`UncompressedLength`                                                                       |

据此可还原下载流程：

1. 匿名登录 Steam（`LogOnAnonymous`），等待 `LoggedOnCallback`；不涉及账号密码、令牌或本机 Steam 登录态。
2. 用公开接口把物品 ID 换成 `hcontent_file`（清单 GID）、`file_size` 与 `time_updated`。
3. 取清单 request code（`GetManifestRequestCode`）；若返回码要求 depot 身份，则还需确认工坊物品对应的 depot ID 取值。
4. 取 CDN 主机（`GetServersForSteamPipe`），必要时为具体主机取 CDN token（`GetCDNAuthToken`）。
5. 下载并解析清单，按 `FileData.FileName`、`ChunkData.Offset/Length` 逐块下载，校验 `ChunkID`（SHA-1）与 `FileHash`。
6. 在 staging 目录组装、校验后原子改名为正式目录；记录清单 GID 与时间戳，供后续更新检查。

**尚未实测、必须在 P0 确认的四点：**

| 编号 | 待验证项                                                      | 影响                                                         |
| ---- | ------------------------------------------------------------- | ------------------------------------------------------------ |
| V1   | 匿名连接能否为 App 394360 的工坊清单取得 request code         | 决定路线是否成立；失败则只能评估 steamcmd 兜底，或放弃本能力 |
| V2   | 匿名能否取得 depot key；工坊清单/分块是否加密                 | 决定是否需要 `GetDepotDecryptionKey` 与 AES 处理             |
| V3   | 分块下载是否需要 CDN token，token 是否按主机变化              | 决定请求头与失败重试策略                                     |
| V4   | 并发上限、限速与国内 CDN 路由（`xz.*` 主机曾在 TLS 阶段失败） | 决定默认并发、超时与主机回退                                 |

另外，工坊物品对应的 `depotId` 取值（App ID、物品 ID 或专用映射）属于 P0 的实测内容，不应按推测写死。

## 4. 实现路线对比

| 维度       | A. .NET sidecar（SteamKit2）                                                                 | B. 纯 Node 自研                                 | C. steamcmd 子进程                                |
| ---------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------- |
| 依赖       | SteamKit2 3.4（.NET 8）或 2.x（netstandard2.0/.NET Framework）；protobuf-net                 | `steam-user` 等社区库 + 自写清单/CDN/解密       | Valve 官方 `steamcmd.exe`，需首次下载或随包分发   |
| 包体增量   | 3.4 自包含约 +70 MB；2.x + .NET Framework 可压到 +3–5 MB，但需先确认 2.x 是否含 `CDN.Client` | +2–5 MB                                         | +5–35 MB（含自更新目录），不含运行时              |
| 协议风险   | 低：清单解析、CDN、加密由库维护                                                              | 高：需自研并跟随 Steam 协议变化，无现成测试夹具 | 低：Valve 自身实现                                |
| 进度与续传 | 可分块、可计算字节进度、可暂停                                                               | 同左，但全部自研                                | 仅文本进度，暂停/续传弱，失败信息需解析本地化输出 |
| 许可与合规 | LGPL-2.1（动态链接需附带许可与源码获取方式）                                                 | 取决于依赖                                      | Valve 许可；分发与静默下载需核对条款              |
| 实现量     | 中                                                                                           | 大                                              | 小                                                |
| 结论       | **推荐用于生产**；P0 先用 3.4 验证协议                                                       | 不推荐首版                                      | 备选/兜底；若 A 的体积不可接受再评估              |

本机已具备 P0 条件：`dotnet --list-sdks` 为 `8.0.425`，运行时含 `8.0.10`/`8.0.31`；SteamKit2 3.4 与 protobuf-net 的 DLL 已在参考实现目录内，可直接引用做验证。仓库也已有编译原生辅助程序的先例（[scripts/build-performance-monitor.cjs](../scripts/build-performance-monitor.cjs) 用系统 `csc.exe` 生成 15 KB 的 .NET Framework 程序），若最终选择 2.x 方案，可沿用同一构建与打包方式。

## 5. 目标架构

### 5.1 组件

```text
渲染器（工坊详情/下载面板）
   │  IPC: workshop-offline:*
   ▼
主进程 electron/workshop-offline.cjs
   │  任务状态、磁盘配额、路径校验、更新检查、扫描对接
   ▼
electron/workshop-fetcher.cjs（sidecar 生命周期）
   │  NDJSON 事件：stage/progress/log/error/done
   ▼
resources/workshop-fetcher/workshop-fetcher.exe（.NET + SteamKit2）
   │  匿名连接、request code、CDN 清单与分块、校验
   ▼
<userData>/workshop-cache/394360/<itemId>/
```

### 5.2 存储与记录

| 内容     | 位置                                                   | 说明                                                                                          |
| -------- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| 模组内容 | `<userData>/workshop-cache/394360/<itemId>/`           | 按现有扫描的 `descriptor.mod` 结构落盘，保持 `path=` 相对内容可读                             |
| 索引     | `<userData>/workshop-cache/index.json`                 | `schemaVersion`、逐项 `manifestId/fileSize/timeUpdated/files[]/status/installedAt/verifiedAt` |
| 下载任务 | `<userData>/workshop-download/<jobId>.json`            | 当前清单、已完成分块、目标大小、失败原因；重启后可续传                                        |
| 暂存     | `<userData>/workshop-cache/.staging/<itemId>-<jobId>/` | 校验通过后原子改名，避免半成品被扫描到                                                        |
| 日志     | `<userData>/diagnostics/workshop-offline.log`          | 只记阶段、字节数与主机名，不记 token、cookie 或清单正文                                       |

索引与任务文件采用“临时文件 + 原子替换”，最大条目数与总容量设上限（建议单项 8 GiB、缓存总量可在设置页调整，默认不自动清理）。

### 5.3 与现有扫描/启动的对接

- `launcher-service.cjs` 的工坊扫描增加一个缓存根，条目仍为 `source: "workshop"`，新增 `origin: "ironclad"`、`cachePath`、`manifestId`。ID 保持 `workshop:<id>`，播放集、快照、覆盖检查的现有语义不变。
- 同一 ID 同时存在 Steam 安装与本地缓存时，**优先 Steam 路径**；缓存副本仅在 Steam 路径不可用时参与启用，并在详情中标注来源。两者清单 GID 不同即显示“与 Steam 版本不一致”，不自动覆盖。
- 启动路径复用现有 `ironclad_ugc_<id>.mod` 生成逻辑（第 1739–1776 行）：把 `path=` 指向缓存目录即可，不需要新增启动分支；该行为 P2 的实测项（无 Steam 运行时游戏是否按 descriptor 加载）。
- 版本隔离实例共享同一份缓存（与现有“Steam 工坊内容仍共享”的约定一致）。

### 5.4 下载核心的边界

- 单进程、单任务：同一时刻只跑一个 sidecar 任务，分块并发默认 8（可在 4–16 调整），不与 Steam 下载争抢。
- 取消：先发取消指令，超时后终止进程树；staging 保留，任务记录标记 `cancelled`。
- 校验：逐块 SHA-1 + 文件级 SHA-1，任何不匹配只重试该块（默认 3 次），不整体重下。
- 路径安全：拒绝绝对路径、`..`、设备名、符号链接与超出目标目录的写入；文件名按 NTFS 规范化后再比较。
- 长路径：沿用启动器现有的 `\\?\` 前缀与规范化函数，避免超过 260 字符的模组路径写入失败。
- 大小保护：清单声明大小与磁盘剩余空间比对，低于 1.2 倍余量直接拒绝并说明所需空间。

## 6. 用户流程

1. 未连接 Steam 时，工坊页顶部出现“离线下载”入口：可粘贴工坊链接或物品 ID；已有缓存条目直接显示在“本地副本”分组。
2. 选择物品后显示公开详情与确认框：标题、`file_size`、清单时间、目标目录、磁盘余量、来源说明与合规提示；确认后开始下载。
3. 下载面板显示阶段（连接、取清单、下载分块、校验、落盘）、百分比、速度、剩余时间；支持暂停/继续/取消；失败给出可执行原因（无网络、CDN 拒绝、空间不足、清单变更）。
4. 完成后模组库出现该模组，来源标注“创意工坊（本地副本）”，可加入播放集并正常启动。
5. “检查更新”用公开接口的 `time_updated`/`hcontent_file` 与索引比较，只提示不自动下载；确认后按新清单重下并原子替换。
6. 删除走现有删除语义（二次确认、移入可恢复区），缓存索引同步更新。
7. Steam 恢复可用后不自动迁移、不改写 Steam 库；提供“在 Steam 中订阅”入口，由用户决定。

### 6.1 目录浏览的边界

公开搜索接口需要 API key（3.2 已实测 403），v1 因此**不提供**按关键词/分类浏览工坊目录，只提供：

- 按 ID/链接下载；
- 当前播放集、缺失项和已缓存条目的入口；
- 物品详情（`GetPublishedFileDetails`）与合集展开（`GetCollectionDetails` 可匿名 POST）。

若后续要完整目录，需自建后端代理或申请 key，单独评估，不并入本方案。

## 7. 影响面清单

| 模块                                                                                          | 影响                                                                | 备注                                     |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ---------------------------------------- |
| [launcher-service.cjs](../electron/launcher-service.cjs)                                      | 增加缓存根扫描、`origin/cachePath` 字段、同 ID 优先级规则           | 扫描结果与现有 `workshop:` 语义兼容      |
| [steam-missing.cjs](../electron/steam-missing.cjs)                                            | 缺失项面板增加“用启动器下载”入口                                    | 不改变现有 SDK 补齐流程                  |
| [mod-project-upstream.cjs](../electron/mod-project-upstream.cjs)                              | 上游更新要求路径以 `/workshop/content/394360/<id>` 结尾             | 缓存路径不符合，需要按 `origin` 放宽断言 |
| [mod-coverage.cjs](../electron/mod-coverage.cjs) / [campaigns.cjs](../electron/campaigns.cjs) | 只读内容路径，预期无需改动                                          | P2 用现有覆盖测试核对                    |
| [playset-transfer.cjs](../electron/playset-transfer.cjs)                                      | 导入导出仍用 `workshop:<id>`                                        | 无变更                                   |
| 打包                                                                                          | sidecar 与 DLL 放入 `extraResources`；`verify-package.cjs` 增加校验 | 便携包体积、许可清单与签名同步更新       |
| 文案                                                                                          | 12 种界面语言新增下载相关文案                                       | 遵循现有 i18n 测试                       |
| 文档                                                                                          | README 功能列表、CONTRACT 的 IPC 段、ROADMAP 排期                   | 方案批准后再改，避免“文档先行、实现未到” |

## 8. 安全、合规与风险

| 风险                | 说明                                                                                                        | 处理                                                                                   |
| ------------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Steam 条款          | 《Steam 订户协议》与工坊法律条款对“经非 Steam 渠道获取内容”没有明确许可；公开模组免费不等于允许绕过分发渠道 | 默认关闭、首次使用明确告知；只处理公开可见物品；不涉及付费内容；由用户自行决定是否启用 |
| 账号风险            | 方案全程匿名，不使用、不保存任何账号凭据，不读写本机 Steam 登录态                                           | 代码层面禁止账号输入；日志不含令牌                                                     |
| 写入 Steam 库与 ACF | 参考实现会写 `appworkshop_394360.acf`，可能被 Steam 判定为待更新或在校验时覆盖                              | v1 不写；若后续支持，需单独评审，提供备份与回滚                                        |
| 协议漂移与限流      | 匿名权限、request code 规则、CDN 行为可能随时调整；高频请求可能被限流                                       | P0 明确失败模式；默认低频、单任务、指数退避；失败不重试整任务                          |
| 网络与区域          | 国内 CDN 主机可能出现 TLS 握手失败（参考日志中的 `xz.pphimalayanrt.com`）                                   | 主机列表轮换、失败切换备用主机、记录主机名便于诊断                                     |
| 下载内容安全        | 模组文件是不可信输入                                                                                        | 路径穿越与符号链接校验、大小上限、只写目标目录、不执行下载内容                         |
| 许可                | SteamKit2 为 LGPL-2.1，protobuf-net 为其依赖                                                                | 动态链接、随包附许可与源码获取说明，更新 `licenses/` 与第三方声明                      |
| 杀软与信誉          | 新增的下载型可执行文件容易被误报                                                                            | 代码签名、随包校验、首版在文档中标注；必要时改用 steamcmd 以降低“自研下载器”的误报面   |
| 磁盘与并发          | 大模组（参考值 1.37 GB）会与 Steam 下载争抢带宽与磁盘                                                       | 单任务、并发上限、空间预检、可在设置中暂停                                             |

## 9. 分阶段计划

| 阶段 | 内容                                                                                                      | 产出                                            | 估算   |
| ---- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ------ |
| P0   | 协议验证 spike：匿名登录、request code、清单、小物品全量（3366697523，5.6 MB）、大物品仅清单（820260968） | 一份含成功/失败模式与耗时的验证记录；确认 V1–V4 | 1–2 天 |
| P1   | 下载核心：sidecar、NDJSON 协议、分块并发、校验、断点、取消、路径与大小保护                                | 可独立运行的 `workshop-fetcher.exe` 与契约测试  | 3–5 天 |
| P2   | 主进程服务与扫描集成：`workshop-offline.cjs`、IPC、缓存索引、扫描根、descriptor 注册、同 ID 优先级        | 无 Steam 时可下载并启动模组的闭环               | 3–4 天 |
| P3   | 界面：入口、确认框、下载面板、进度/暂停/取消、错误文案、12 语言                                           | 工坊页与模组库的完整交互                        | 3–5 天 |
| P4   | 更新检查、删除与恢复、磁盘配额与清理、Steam 恢复后的提示                                                  | 生命周期完整                                    | 2–3 天 |
| P5   | 打包、许可、包校验、真实环境验收、文档与 ROADMAP 同步                                                     | 可发布的便携包与验收记录                        | 3–5 天 |

合计约 15–24 个工作日。若 P0 证明匿名 request code 不可用，则回到路线选择（C 或不做），不进入 P1。

## 10. 验收标准

| 类别     | 标准                                                                                         |
| -------- | -------------------------------------------------------------------------------------------- |
| 功能     | 完全退出 Steam 后，下载 3 个不同规模模组（<10 MB、约 300 MB、>1 GB）并成功启动游戏加载       |
| 一致性   | 与 Steam 已安装的同清单副本逐文件 SHA-1 对比一致；清单 GID 不同则明确提示而非覆盖            |
| 健壮性   | 断网、CDN 拒绝、磁盘不足、清单中途变更、取消与重启续传均有可执行提示，且不留下半成品被扫描到 |
| 安全     | 路径穿越、绝对路径、符号链接、超大文件样本全部被拒绝并有测试覆盖                             |
| 隔离     | 单元测试使用模拟 sidecar 输出与本地 HTTP 夹具，不触碰真实 Steam 账号、订阅或游戏进程         |
| 真实只读 | 至少一次真实匿名下载与一次“Steam 运行时同 ID 冲突”核对，记录主机、耗时与字节数               |
| 打包     | `verify:package` 覆盖新增资源与许可；记录体积增量；12 语言文案齐全；可访问性检查通过         |
| 非回归   | 现有 Steam 在线路径的测试全绿；未连接 Steam 时原有页面行为不变                               |

## 11. 待决问题

| 编号 | 问题                                                                               | 建议默认                            |
| ---- | ---------------------------------------------------------------------------------- | ----------------------------------- |
| Q1   | 下载落点：独立缓存（推荐）还是写入 Steam 库并维护 acf？                            | 独立缓存；acf 二期再议              |
| Q2   | 包体：可接受 +20–70 MB 的 .NET sidecar，还是优先 steamcmd 的小体积与较差进度体验？ | 先按 .NET 评估，P0 后按实测体积决定 |
| Q3   | v1 是否接受“只按 ID/链接下载”，不做目录搜索？                                      | 接受；目录能力另立方案              |
| Q4   | 合规姿态：是否在 README 与首次使用对话框中明确说明，并默认关闭？                   | 是                                  |
| Q5   | 更新策略：只提示，还是允许后台自动更新？                                           | 只提示，手动确认                    |

## 12. 建议

1. 先做 P0，只验证协议边界，不写产品代码；P0 通过后再决定 A/C 路线与包体预算。
2. 首版做“独立缓存 + 自有 descriptor”的最小闭环，不写 Steam 库、不碰 acf，把冲突面降到最低。
3. 把能力定位为“Steam 不可用时的离线后备”，而不是替代 Steam 工坊；默认关闭，首次使用明确告知来源与限制。
4. 若 P0 发现匿名 request code 不稳定或区域网络不可用，应停止实现，保留本文件作为结论记录，避免投入后才发现不可交付。

## 附录 A：本次实测命令（可复现）

```powershell
# 物品元数据（匿名，无需 key）
$body = 'itemcount=2&publishedfileids[0]=820260968&publishedfileids[1]=3366697523'
Invoke-WebRequest -Uri 'https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/' `
  -Method Post -Body $body -ContentType 'application/x-www-form-urlencoded'

# CDN 目录（匿名）
Invoke-WebRequest -Uri 'https://api.steampowered.com/IContentServerDirectoryService/GetServersForSteamPipe/v1/?cell_id=0&max_servers=8'

# 清单正文：不带 request code 时 401
Invoke-WebRequest -Uri 'https://cache1-hkg1.steamcontent.com/depot/394360/manifest/208074724034054055/0' -SkipHttpErrorCheck
```

## 附录 B：参考实现文件清单（只读核对）

| 文件                                                 | 用途                                     |
| ---------------------------------------------------- | ---------------------------------------- |
| `runtime\lib\workshop\SteamKit2.dll`                 | Steam 客户端协议与 CDN 下载              |
| `runtime\lib\workshop\protobuf-net.dll`              | SteamKit2 的 protobuf 运行时             |
| `runtime\Langou.Content.Runtime.exe`                 | 下载执行体（含 `LogOnAnonymous` 等符号） |
| `data\diagnostics\workshop-download-errors.log`      | 阶段、主机、并发与耗时                   |
| `data\content-cache\hoi4\backup-394360\*.manifest`   | 已下载清单缓存                           |
| `D:\Steam\steamapps\workshop\appworkshop_394360.acf` | 安装登记（`WorkshopItemsInstalled`）     |
