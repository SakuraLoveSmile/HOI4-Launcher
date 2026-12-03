# 第三方许可

本目录保存 IRONCLAD 打包时随附的第三方材料：各家库的许可文本、来源与哈希记录。OpenPGP 与 xz 的部分已随 Paradox Mods 支持在 2026-12-02 移除。

## Koffi 3.3.6

Steam 创意工坊的扩展排序使用未修改的 [Koffi 3.3.6](https://github.com/Koromix/koffi) 和同版本 `@koromix/koffi-win32-x64`，许可为 MIT。完整版权和许可声明随库保留在 `resources/app.asar.unpacked/node_modules/koffi/LICENSE.txt`；原生模块独立保留在相邻 `@koromix/koffi-win32-x64/win32_x64/koffi.node`。包核验检查版本、许可文件、入口和原生模块与已安装依赖一致。

## pinyin-pro 3.29.5

命令面板的拼音匹配使用未修改的 [pinyin-pro 3.29.5](https://github.com/zh-lx/pinyin-pro)，许可为 MIT。版权与许可全文随包保留在 `licenses/pinyin-pro-LICENSE.txt`，对应 `node_modules/pinyin-pro/LICENSE`。它作为渲染层依赖由 Vite 打进页面包，按需动态加载（只有标签里出现汉字时才加载）；加载失败时命令面板退回按名称匹配，不影响其它功能。
