# Agent Note：桌面版 Phase 3，切片 B——稳定性基建（崩溃处理 + 诊断包）

Status: implemented

[English](2026-08-14-desktop-surface-phase3-slice-b-stability-base.md) | 中文

## Problem（问题）

Phase 3（分发与生态）在打包与更新之前需要稳定性基座：落在 harness home 的崩溃轨迹、宿主 stderr 有界落盘、以及一键问题诊断包（会话日志 + 配置 + 日志）且凭据绝不导出。此前主进程三者皆无——宿主子进程 stderr 直接继承到开发控制台、打包后即丢失；渲染进程崩溃也没有恢复路径。

## Decision（决策）

### 有界文件日志与宿主 stderr 捕获

- `logs.ts`（`appendLog`）向 `<home>/logs/<name>.log` 追加，超过 2 MiB 上限轮转到 `.1`——纯 Node，壳层单测直接驱动；日志失败绝不放倒壳层（仅写 stderr）。
- `host-process.ts` 把宿主子进程 stderr 由 `inherit` 改为 pipe，逐行 tee 到 `logs/desktop-host.log` 与父进程 stderr（开发控制台保持实时）；持久化的行经 `strip-ansi-cjs` 剥除 ANSI，使 CLI 的颜色输出不会污染日志或诊断包。宿主的重启/退避逻辑不动。

### 崩溃处理

- `crash-handler.ts`（`installCrashHandlers`）经 `app.setPath('crashDumps', …)` 把崩溃转储路由到 `<home>/crashes`，启动 Electron crash reporter（禁用上传）；`render-process-gone`（非 clean）reload 崩溃窗口，渲染端与（可能已重启的）宿主重连；`child-process-gone` 记录事件。每个事件写入壳层日志。

### 问题诊断包

- `diagnostics.ts`（`collectDiagnosticBundle(homeDir, zipPath)`）经 `archiver` 打包 home 的支持材料：`sessions/`、`logs/`、`crashes/` 树（深度封顶、确定性顺序）、`settings.yaml`，以及生成的 `credentials.md`——把 `.credentials.yaml` 缩减为**存在性摘要：仅引用名，值绝不导出**（OS 钥匙串不动）。返回收集条目列表。
- 菜单「文件 → 导出诊断包…」打开原生保存对话框并写 zip；失败以消息框 + 壳层日志呈现。

### Fixture 通道测试钩子

E2E 从主进程驱动收集器（原生对话框 DOM 不可达）：`DSH_DESKTOP_FIXTURE` 下主入口在主进程 global 暴露 `__dshDesktopDiagnostics.collect(zipPath)`；冒烟测试先在临时 home 播种，经 `electronApp.evaluate` 调用，断言 zip 含播种会话标记 + settings + 脱敏凭据摘要，且绝不包含原始凭据文件。

## Alternatives considered（备选方案）

- **保持宿主 stderr 继承**：否决——打包应用丢失轨迹；pipe 同时保留开发实时输出与持久化。
- **shell-out 打 zip**：否决——`archiver` 是仅入壳层的纯 JS 依赖（不触核心包）；无原生工具依赖。
- **原样导出 `.credentials.yaml`**：直接否决——诊断包本意可分享；仅存在性保证安全。

## Consequences（影响）

- 崩溃渲染进程自愈（reload）、每个崩溃/宿主退出事件入壳层日志、宿主 stderr 有界持久化——全部落在 `<home>/logs` + `<home>/crashes`，诊断包携带完整失败轨迹。
- 诊断包菜单一键可导出且可安全分享（无凭据值）；收集器无 Electron 依赖，以临时 home 树做单测，E2E 全链路验证真实主进程路径。
- 新增壳层依赖：`archiver`（运行时）+ `yauzl`（测试）；核心包零改动。
- 延后：崩溃转储上传（暂无服务端）、渲染端崩溃 toast、安装器侧打包 crash dumps 路径（M3-A）——应用现在在启动时自行创建 `<home>/crashes`，打包应用无需安装器步骤处理 dumps 目录。
