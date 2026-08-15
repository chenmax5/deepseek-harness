# `@deepseek-ai/dsh-client-ui-terminal`

[English](README.md) | 中文

VS Code 式集成终端面板（xterm.js），作为会话视图标签：列出会话的终端、打开新终端，并经 `terminal.readRaw` 拉取 RAW PTY 流渲染活动终端——转义序列原样保留，全屏程序（vim、top）原生渲染。每个按键经 `terminal.write` 立即直通（无行缓冲、不等落定），视口随面板经 `terminal.resize` 自适应。owner 为会话的活体 agent，因此面板终端随会话关闭；默认不挂载模型侧终端工具，面板终端保持 UI 独占。由 desktop profile（[`dsh-desktop-app`](../../bundle/desktop/README.md)）挂载。

## Model Experience（模型体验）

None, as this browser-side UI plugin registers no prompt, tool schema, or result of its own — it drives the `terminal.*` api domain, whose host service owns the PTY lifecycle.

#### KV Cache effect（KV 缓存影响）

None directly; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work（已知限制与延期工作）

- **拉取式输出** —— 面板以 100ms 轮询 raw 尾部，而非接收推送增量；延迟受轮询周期约束。
- **模型工具的宿主滚动条仍为行式** —— 模型面向的 `terminal.read`/`terminal.send` 路径保持净化与落定语义；面板的 raw 路径才是交互表面。
