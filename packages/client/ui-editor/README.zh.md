# `@deepseek-ai/dsh-client-ui-editor`

[English](README.md) | 中文

内置文件编辑器，作为会话视图标签：左侧文件树侧栏（经 `host.listFiles` 逐层列出、可展开）旁挂 CodeMirror 6 编辑面。点击文件经 `host.readFile` 读入编辑器；Save 经 `host.writeFile` 写入当前文档——操作者的显式 Save 即授权，与 diff 审阅路径同一直接写入纪律。工作区根为会话列表的 cwd 事实。选型 CodeMirror 6 而非 Monaco（计划中的轻量选择，控制 bundle 体积）；语法高亮延后。由 desktop profile（[`dsh-desktop-app`](../../bundle/desktop/README.md)）挂载。

## Model Experience（模型体验）

Indirectly, through the operator's edits: the files this editor reads and writes are the same workspace files the model's tools mutate, so an edit made here is immediately visible to the next tool call against the file.

#### KV Cache effect（KV 缓存影响）

None directly; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work（已知限制与延期工作）

- **两层树** —— v1 一次展开一层目录；更深分支延后。
- **无语法高亮/语言服务** —— CodeMirror 核心未带语言包（体积考量）。
- **整文件保存** —— Save 整文件替换；staged 写模式（P2-F）另行评审。
