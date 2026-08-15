# `@deepseek-ai/dsh-client-directory-picker-electron`

[English](README.md) | 中文

[目录选择 seam](../../host/directory-picker/README.md) 的 Electron 目录选择后端：注册 `ctx.directoryPicker` 并提供 `native` 能力，经桌面 IPC 桥（`ctx.desktopBridge`，由 connection 包的桌面传输提供）打开 Electron 主进程自带的目录对话框。desktop profile（[`dsh-desktop-app`](../../bundle/desktop/README.md)）用它替换与 webserver 绑定的 auto 选择器与 OS 命令原生后端。本包位于 client 组仅因其消费的桥面（`dsh-client-connection`）在此——插件本身是 host 侧。

## Model Experience（模型体验）

None, as this browser-side surface drives the host OS chooser over the desktop bridge and registers no prompt, tool schema, or result of its own.

#### KV Cache effect（KV 缓存影响）

None directly; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work（已知限制与延期工作）

- **不转发 abort** —— v1 中 pick 的 AbortSignal 无法跨 IPC 边界；调用方取消后仍等待操作者（记录于 phase-1 agent note）。
