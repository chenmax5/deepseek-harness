# `@deepseek-ai/dsh-client-ui-codebase`

[English](README.md) | 中文

输入触发管线的代码库 `@` 引用源：输入 `@` 时经 `host.search` 在会话工作区根（会话列表的 cwd 事实）上给出文件/目录候选，按名称与相对路径过滤。pick 候选插入引用芯片，模型序列化为 `<file>rel/path</file>`——宿主 agent 可据此还原为路径的注入上下文形式，模型获得精准上下文而客户端从不读取文件内容。候选回滚按会话缓存以支撑同步芯片装饰，会话列表变化（切换工作区）即失效。由 desktop profile（[`dsh-desktop-app`](../../bundle/desktop/README.md)）挂载；浏览器 profile 不挂载该源。

## Model Experience（模型体验）

Indirectly, through the input-trigger pipeline: each picked reference serializes into the outgoing prompt as `<file>rel/path</file>`, so the model receives explicit, precise context with no prompt-size cost from unrelated files.

#### KV Cache effect（KV 缓存影响）

None directly; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work（已知限制与延期工作）

- **仅名称/路径匹配** —— 候选来自 `host.search`，匹配文件与目录名（全文搜索为 P2-D2）。
- **同步 lexicon 以最近一次搜索为温** —— 工作区切换后芯片装饰在下次交互时追上。
