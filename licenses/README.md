# 第三方许可

本目录保存 IRONCLAD 打包时随附的第三方材料：各家库的许可文本、来源与哈希记录。OpenPGP 与 xz 的部分已随 Paradox Mods 支持在 2026-12-02 移除。

## Koffi 3.3.6

Steam 创意工坊的扩展排序使用未修改的 [Koffi 3.3.6](https://github.com/Koromix/koffi) 和同版本 `@koromix/koffi-win32-x64`，许可为 MIT。完整版权和许可声明随库保留在 `resources/app.asar.unpacked/node_modules/koffi/LICENSE.txt`；原生模块独立保留在相邻 `@koromix/koffi-win32-x64/win32_x64/koffi.node`。包核验检查版本、许可文件、入口和原生模块与已安装依赖一致。

## steam-user 5.3.0、steam-session 1.9.4、uqr 0.1.3

启动器下载（[模组仓库与启动器下载](../docs/mod-repository.md) 第 3 节）在独立的下载进程里使用未修改的 [steam-user 5.3.0](https://github.com/DoctorMcKay/node-steam-user) 和 [steam-session 1.9.4](https://github.com/DoctorMcKay/node-steam-session) 登录 Steam、取得清单请求码和解密密钥；扫码登录的二维码由主进程用 [uqr 0.1.3](https://github.com/unjs/uqr) 生成。三者许可均为 MIT，作为主进程依赖随 `resources/app.asar` 里的 `node_modules` 打包，许可全文保留在各自目录（如 `node_modules/steam-user/LICENSE`）。包核验检查三者的版本、入口文件和许可文件与已安装依赖一致。

间接依赖的许可为 MIT、BSD-3-Clause（protobufjs 与 `@protobufjs/*`）、Apache-2.0（bytebuffer、long、permessage-deflate、websocket-extensions，均没有 NOTICE 文件），以及 node-bignumber 使用的 Tom Wu jsbn 许可（宽松许可，要求保留版权与免责声明，原文随包在 `node_modules/node-bignumber/LICENSE`）。`@doctormckay/stdlib`、agent-base、cuint、file-manager、socks-proxy-agent 只在各自 `package.json` 里声明 MIT，没有单独的许可文件。

## pinyin-pro 3.29.5

命令面板的拼音匹配使用未修改的 [pinyin-pro 3.29.5](https://github.com/zh-lx/pinyin-pro)，许可为 MIT。版权与许可全文随包保留在 `licenses/pinyin-pro-LICENSE.txt`，对应 `node_modules/pinyin-pro/LICENSE`。它作为渲染层依赖由 Vite 打进页面包，按需动态加载（只有标签里出现汉字时才加载）；加载失败时命令面板退回按名称匹配，不影响其它功能。
