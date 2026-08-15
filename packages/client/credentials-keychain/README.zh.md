# `@deepseek-ai/dsh-client-credentials-keychain`

[English](README.md) | 中文

[凭据引用 seam](../../credentials/credentials/README.md) 的 OS 钥匙串提供方：provider 管理的可写来源是桌面壳的加密密钥库，由 Electron 主进程（`safeStorage`——Windows 用 DPAPI、macOS 用 Keychain、Linux 用 libsecret）经桌面 IPC 桥（`ctx.desktopBridge`）提供。desktop profile（[`dsh-desktop-app`](../../bundle/desktop/README.md)）用它替换 `dsh-credentials-local`；被其遮蔽的 `.env`/文件来源按设计移除——桌面部署的密钥属于 OS 钥匙串而非明文文件。本包位于 client 组仅因其消费的桥面（`dsh-client-connection`）在此——插件本身是 host 侧。

## Model Experience（模型体验）

Indirectly, through the credential values this provider stores and resolves over the desktop bridge: consumers of `ctx.credentials` own any model-facing use an authorized value enables.

#### KV Cache effect（KV 缓存影响）

None directly; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work（已知限制与延期工作）

- **依赖 OS 加密可用性** —— 当 `safeStorage.isEncryptionAvailable()` 为 false 时（如无钥匙环的无头 Linux 会话），`keychain:get`/`set` 会 loud 失败。
