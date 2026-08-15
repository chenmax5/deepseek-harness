# `@deepseek-ai/dsh-fs-files`

[English](README.md) | 中文

内置编辑器所需的宿主侧文件内容能力：经文件系统 seam（`ctx.fs`）读取单文件全文、写入单文件、列出一级目录（文件与目录），解析方式与工具完全一致——操作者在编辑器中的显式 Save 即授权，写入经工具所用的同一套原子 provider 机制，不重入审批瀑布。每个方法受调用方 signal 约束，失败返回结构化 code，由 api 网关映射到 wire（缺失目标 `file-not-found`，其余 `internal`）。

服务以 `ctx.fsFiles` 提供，支撑 `host.readFile`/`host.writeFile`/`host.listFiles` 网关方法；api proxy 惰性取用，未挂载本包的 profile 返回 `file-unavailable`。由 base bundle 在 `dsh-fs-patch` 与 `dsh-fs-search` 旁挂载。

## Model Experience（模型体验）

Indirectly, through the built-in editor the operator drives: the files this service reads and writes are the same workspace files the model's tools mutate, so an operator edit made here is immediately visible to the next tool call against the file.

#### KV Cache effect（KV 缓存影响）

None directly; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work（已知限制与延期工作）

- **仅整文件读写** —— v1 无流式、分块编辑或版本门控保存；编辑器 Save 整文件替换。
- **列表仅一层** —— 客户端逐目录发列表遍历树；无递归快照。
- **无写审批瀑布** —— 操作者的 Save 即授权（设计如此；staged 写模式 P2-F 另行评审）。
