# `@deepseek-ai/dsh-fs-patch`

[English](README.md) | 中文

审阅 UI 的补丁写入路径：经文件系统 seam（`ctx.fs`）对单条 write/edit 工具 hunk 应用或回退，按会话工作区 cwd 解析路径——与产生该 hunk 的工具调用完全一致。操作者在 UI 中的显式接受/拒绝即是授权，因此本服务直接经工具所用的同一套原子 provider 机制写盘，不再进入审批瀑布。漂移 fail-fast：文件内容与 hunk 基线不符时绝不覆盖。

服务以 `ctx.fsPatch` 提供，支撑 `host.applyPatch` 网关方法；api proxy 惰性取用，因此未挂载本包的 profile 会返回 `patch-unavailable` 而非自行写盘。由 base bundle 在 `dsh-tool-fs` 旁挂载。

## Model Experience（模型体验）

Indirectly, through the write/edit tool hunks this service applies or reverts over the filesystem seam: the tool call whose change the operator rejects owns the model-visible effect, and this package's revert restores the file to the state before that call.

#### KV Cache effect（KV 缓存影响）

None directly; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work（已知限制与延期工作）

- **v1 不可回退新建文件 hunk** —— fs seam 无删除能力；审阅 UI 对 `oldText` 为 null 的 hunk 隐藏 Reject 操作，本服务被直接调用时返回 `patch-conflict`。
- **无沙箱策略瀑布** —— 操作者的 Reject 即授权（设计如此）；写入仍经 provider 的约束根与原子机制。
