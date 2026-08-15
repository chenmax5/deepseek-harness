# Agent Note: 桌面打包——为 NSIS 工具链固定 @electron/get 3.1.0

Status: implemented

[English](2026-08-15-desktop-packaging-electron-get-override.md) | 中文

## Problem

`pnpm --filter @deepseek-ai/dsh-desktop run package:win` 在打包应用之后、下载 NSIS 工具链时崩溃：app-builder-lib 的 `resolveCacheMode` 抛出 `TypeError: Cannot read properties of undefined (reading 'ReadWrite')`。app-builder-lib 26.15.3 从 `@electron/get` 读取 `ElectronDownloadCacheMode`，该导出自 @electron/get 3.1.0 起才存在，而其自身声明的 `^3.0.0` 范围解析到了缺少该导出的 3.0.0。未打包构建（`electron-builder --dir`）从不经过该路径，因此应用本身能打包而安装器步骤失败。

## Decision

`pnpm-workspace.yaml` 覆盖 `'@electron/get@3.0.0': '3.1.0'`：把解析到的 3.0.0 实例固定为 3.1.0，后者仍在 app-builder-lib 声明的 `^3.0.0` 范围内并补上了缺失的导出。选择器精确匹配 3.0.0，因此解析到更新大版本的实例不受影响。workspace 注释记录了原因，包括移除覆盖的条件（app-builder-lib 不再解析 `^3.0.0`）。

## Alternatives considered

- **`pnpm update @electron/get`** —— 否决：它把无关范围（hono、jose、express-rate-limit、eventsource 等）重新解析进 lockfile，却仍保留 3.0.0，变更无所得。
- **升级 electron-builder/app-builder-lib** —— 否决：electron-builder 26.15.3 精确固定 app-builder-lib 26.15.3，而 app-builder-lib 26.15.4 至 26.15.7 仍声明 `^3.0.0`，可用补丁都无法修复该错配。
- **本地补丁 app-builder-lib** —— 否决：对编译产物的 `patchedDependencies` diff 比一行覆盖更重，且每次升级都需维护。

## Consequences

- Windows 上 NSIS 安装包可构建：`package:win` 产出 setup exe、blockmap 与供 GitHub Releases 更新通道使用的 `latest.yml`。
- lockfile 变更最小——仅 3.0.0 → 3.1.0 的解析条目。
- 一旦 app-builder-lib 的范围不再解析到 3.0.0，覆盖即失效；workspace 注释写明了该移除条件。
