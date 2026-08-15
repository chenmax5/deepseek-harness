# Agent Note：桌面版 Phase 3，更新——electron-updater 接线

Status: implemented

[English](2026-08-15-desktop-surface-phase3-updates-electron-updater.md) | 中文

## Problem（问题）

Phase 3（分发与生态）要交付更新能力。壳层的 `electron-builder.yml` 自 M0 起就配置了 GitHub Releases 发布通道，但没有任何消费方：打包应用没有更新检查、没有下载流程、退出时不安装更新，菜单也没有更新入口。稳定性基座（切片 B）建立了更新事件应写入的壳层日志。

## Decision（决策）

### 主进程更新模块（`src/main/updater.ts`）

`installUpdater(logDir, windows)` 仅在打包构建内接线 `electron-updater`：`autoDownload: true`，事件（`checking-for-update`、`update-available`、`update-not-available`、`error`、`update-downloaded`）追加到壳层日志（`logs/desktop.log`），三个用户可见状态以消息框呈现并锚定到首个活动窗口。它返回菜单项调用的 `checkForUpdates` 动作；非打包构建下该动作改为显示开发版提示，不调用 electron-updater（开发环境没有 `app-update.yml`）。

报告词表是 `src/main/updater-report.ts` 中的纯函数（`reportForUpdate(event, version)` → `{title, detail}`，日志专属事件返回 `undefined`），无 Electron 依赖，壳层单测可直接驱动——与 `protocol-utils.ts` 相同的聚合边界模式。

### 菜单与 M3 文档

「帮助」菜单新增「检查更新…」（`MenuActions.checkForUpdates`），在 `src/main/index.ts` 接线。分发参考文档（`docs/deepseek-harness-desktop-m3.md`，此前只是 electron-builder 注释里的悬空引用）现在记录通道、接线与剩余延后项。

## Alternatives considered（备选方案）

- **启动时定时自动检查**：v1 否决——手动菜单触发即可覆盖操作者路径，且不产生后台网络流量或更新弹窗噪音；定时检查保持延后。
- **渲染进程驱动的更新 UI**：否决——壳层其他原生表面（通知、诊断）已保持渲染进程独立；消息框一致且无需渲染进程协议改动。

## Consequences（影响）

- 打包构建按需检查更新，下载完成的更新在退出时安装；每个事件写入壳层日志，诊断包携带更新轨迹。
- 开发构建不受影响：菜单项显示开发版提示，绝不调用 electron-updater。
- 新增壳层依赖：`electron-updater`（运行时）。核心包零改动。
- 延后：定时后台检查、渲染端更新界面、安装器侧 crash dumps 路径（M3-A；应用现在自行创建 `<home>/crashes`，打包应用无需安装器步骤处理 dumps 目录）。
