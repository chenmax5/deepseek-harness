# `@deepseek-ai/dsh-client-ui-terminal`

[English](README.md) | 中文

持久 PTY 终端面板（xterm.js），作为会话视图标签：列出会话的终端、打开新终端、经读取轮询渲染活动终端的滚动输出，并把键盘输入经 `terminal.send` 转发（与模型侧终端工具一致，等待操作落定——提示符/静默/超时）。工具栏的「系统终端」按钮经特权方法 `host.openTerminal` 在会话项目 cwd 打开系统自带的可见终端——这是行式面板无法覆盖场景（全屏程序、信号、真实历史）的逃生口。owner 为会话的活体 agent，因此面板终端随会话关闭；默认不挂载模型侧终端工具，面板终端保持 UI 独占。由 desktop profile（[`dsh-desktop-app`](../../bundle/desktop/README.md)）挂载。

## Model Experience（模型体验）

None, as this browser-side UI plugin registers no prompt, tool schema, or result of its own — it drives the `terminal.*` api domain, whose host service owns the PTY lifecycle.

#### KV Cache effect（KV 缓存影响）

None directly; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work（已知限制与延期工作）

- **输入等待 send 落定** —— 长时间前台命令会占住面板输入直至后端超时（默认 30s）或 shell 回到提示符；读取轮询在此期间持续渲染输出。
- **拉取式输出** —— 面板以 300ms 轮询终端滚动条，而非接收推送增量。
- **全屏交互程序**（vim、top）渲染退化——注册表按行组织。
