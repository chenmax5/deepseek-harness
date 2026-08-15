# 桌面版分发与更新（Phase 3）

[English](deepseek-harness-desktop-m3.md) | 中文

桌面应用（[`@deepseek-ai/dsh-desktop`](../apps/desktop/README.md)）通过 `electron-builder`（[electron-builder.yml](../apps/desktop/electron-builder.yml)）产出安装包与更新。Phase 3 覆盖打包、自动更新通道，以及下文各说明文档记录的稳定性基座。打包目标已配置 Windows（NSIS）、macOS（DMG）与 Linux（AppImage + deb）。

## 打包模型

harness 宿主以独立 Node 进程运行（[DR-2](../.agents/notes/implemented/architecture/2026-08-13-desktop-surface-m0-electron-shell.md)），绝不在 Electron 内置 Node 上运行。因此打包产物把 `@deepseek-ai/dsh` CLI 及其完整依赖闭包作为真实文件随安装目录发布（`asar: false`），原生模块如 `node-pty` 按宿主 Node ABI 构建（`npmRebuild: false`）。后续可用内置宿主运行时经 `DSH_HOST_NODE` 覆盖替代系统 `node`。

Windows NSIS 目标为按用户安装、可改安装目录（`oneClick: false`、`perMachine: false`）；macOS 目标为标准 DMG，带 hardened runtime 与签名/公证所需的 entitlements；Linux 目标为 AppImage 与 deb。`apps/desktop/build/` 下的图标集（ico/icns/png 及 entitlements plist）为生成的占位标记，首个签名发布前替换为正式品牌素材。

## 自动更新通道

`publish` 段指向 GitHub Releases（`electron-updater` 语义）。主进程已接线 `electron-updater`（[updater.ts](../apps/desktop/src/main/updater.ts)）：「帮助 → 检查更新…」菜单项触发手动检查，下载完成的更新在退出时安装，每个事件写入 shell 日志。非打包构建下更新器保持惰性（开发版仅提示）。延后：定时后台检查、安装器侧 crash dumps 路径（[M3-A](../.agents/notes/implemented/architecture/2026-08-14-desktop-surface-phase3-slice-b-stability-base.md)）。

## 稳定性基座

崩溃处理与诊断包已实现（[稳定性基座](../.agents/notes/implemented/architecture/2026-08-14-desktop-surface-phase3-slice-b-stability-base.md)）：crash dumps 落在 `<home>/crashes`（目录由应用启动时创建，打包应用无需安装器步骤），宿主 stderr 被分流写入 `<home>/logs` 下有界轮转的 shell 日志，「文件 → 导出诊断包」菜单项收集可分享的 zip，其中凭据仅保留存在性摘要。

## 各平台要求

- **Windows**：`pnpm --filter @deepseek-ai/dsh-desktop run package:win` 产出 NSIS 安装包；当前在 Windows 上冒烟。
- **macOS**：签名与公证需要 `CSC_LINK`/`CSC_KEY_PASSWORD` 及公证 CI 平台。
- **Linux**：AppImage 与 deb 需要各自的 Linux CI 平台做安装包冒烟。
