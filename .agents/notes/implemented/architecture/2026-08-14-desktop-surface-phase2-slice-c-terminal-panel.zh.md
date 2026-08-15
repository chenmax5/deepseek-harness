# Agent Note：桌面版 Phase 2，切片 C——集成终端面板（ui-terminal）

Status: implemented

[English](2026-08-14-desktop-surface-phase2-slice-c-terminal-panel.md) | 中文

## Problem（问题）

M2 拆解把 P2-C 界定为会话内终端面板：对话视图中内嵌 xterm.js 表面，可 spawn shell、渲染输出、转发输入。宿主侧素材本已齐备——owner 作用域的持久 PTY 注册表（`packages/terminal/terminal`，`TerminalSessionService`，spawn/read/send/signal/kill/list，exact-Agent 归属）与 bash 后端（`terminal-bash`，基于 `subprocess-local` 中已有的 node-pty）——但没有任何 UI 面向的东西：没有 `terminal.*` api 域、没有客户端面板，且注册表的 owner 契约为 exact-Agent，面板需要一个不经模型工具调用即可持有 PTY 会话的途径。

## Decision（决策）

### 复用 owner 作用域 PTY 注册表；面板终端归会话活体 agent 所有

新增的 `terminal.*` api 域（`ApiProxy` 上六个一元方法：`open`/`read`/`send`/`signal`/`close`/`list`）经 agents 注册表解析会话的活体 agent，并以它为 owner 调用 `TerminalSessionService`——面板 PTY 与模型终端一样随会话拆除而清理，注册表契约零改动。base bundle 刻意不挂载模型面向终端工具（bundle 注释记录了行号命名的理由），因此实践中面板会话保持 UI 独占。

### 协议级 wire 域：拉取式读取 + 等待落定的发送

Wire 形状位于 `api/terminal.ts` + `terminal.schema.ts`（rpc-map、fetch 载体、fixture 通道全部接线）。终端 id 为普通 wire 字符串；注册表的有品牌 id 在宿主侧铸造。`read` 返回一个有界的滚动条分页（`{text, totalLines, lineBegin, lineEnd, truncated}`）——注册表是拉取式的，面板以轮询代替推送增量。`send` 等待操作落定（提示符/静默/超时/退出）并返回剩余 viewport——与模型工具所用词汇一致，面板终端行为如同模型终端。api proxy 经可选 `terminals` 服务（`ctx.get('terminals')`——与 `approval`/`fsPatch` 相同的可选服务模式）触达注册表：profile 未挂载时返回 `terminal-unavailable`，无活体 agent 时返回 `session-not-found`。

### 新客户端包 `packages/client/ui-terminal`

一个 `conversation.view` 标签（id `terminal`，order 20）：列出会话的终端并以 xterm.js 渲染活动终端——300ms 读取轮询（每页 500）绘制输出，输入行本地缓冲并在 Enter 时经 `terminal.send` 提交，标签页可打开/关闭终端（`terminal.open`/`terminal.close`）。面板驱动包内声明的结构化 `TerminalApiFace`，客户端 bundle 对 connection 包保持无值边——接线在唯一注入点（`ctx.get('connection')`）cast，与 ui-tool 审阅面同一纪律。Locale 命名空间 `terminal`（zh/en）。

### Bundle 接线与无 webserver 的模块注册表

base bundle 挂载 `terminal-sessions`（`@deepseek-ai/dsh-terminal`）+ `terminal-shell`（`@deepseek-ai/dsh-terminal-bash`）；desktop bundle 挂载 `ui-terminal`；浏览器 profile 两者都不挂载（浏览器会话没有可持有 PTY 的活体 agent）。接线 desktop profile 时暴露出 `ClientModuleRegistry` 仍要求 `webServer`（bundle 路由 + 首页注入）；现仅在存在 webserver 时挂载（`ctx.inject(['webServer'], …)`）——desktop profile 没有 webserver，其壳经桌面传输读取启动图与 bundle。

## Alternatives considered（备选方案）

- **新建带自有 owner 形态的 UI 终端宿主服务**：否决——注册表的 exact-Agent owner 契约已提供生命周期；活体 agent owner 足够且保持注册表零改动。
- **经新下行流推送终端输出**：v1 否决——注册表为拉取式；轮询与模型工具读取语义一致且保持 wire 精简。
- **在 base bundle 挂载模型面向终端工具**：否决——面板会话必须保持 UI 独占，且工具无需模型访问。

## Consequences（影响）

- 桌面会话获得会话内终端标签；`terminal.*` 为协议级域（rpc-map、schema、fetch 载体、fixture 通道），带两个 wire 错误码（`terminal-unavailable`、`session-not-found`），浏览器安全。
- 面板是 VS Code 式交互终端：渲染经 `terminal.readRaw` 拉取的 RAW PTY 流（转义序列原样保留，vim/top 可用，按有界字节尾提供），每个按键经 `terminal.write` 立即直通（免等待、无落定），视口经 `terminal.resize` 随面板自适应。模型面向的 `terminal.send`/`terminal.read` 路径（净化滚动条 + 落定）保持不变，供终端工具使用。
- 新客户端包 `ui-terminal` 带面板测试；桌面 E2E 冒烟覆盖 打开 → MOTD 渲染 → 键入回显。
- E2E 套件暴露并修复了一处客户端聚合类型破坏：electron 载体测试为 `RpcId` 导入了 apiproxy 根，把宿主侧 `sessions: SessionStore` 的 Context augmentation 拖进客户端程序（破坏了无关测试中 runtime 的 `ISessions` 面）；导入改走 connection 客户端面。两个 IApiClient 测试假体补上 `terminal` 域与 `host.applyPatch`。
- Windows 上面板 shell 为 `powershell.exe`（base bundle 的 `terminal-shell` 行按 `process.platform` 分支；该平台无 bash，prompt 函数输出同样的 OSC 133;D 标记 + `dsh> `，使启动与模型 send 落定保持提示符级精确）。`subprocess-local` 把 POSIX 进程检查降级为空——模型面向的前台进程组 `signal` 在该平台不可用，而面板的 raw 写入路径完全不需要它（键盘 Ctrl+C 与全屏程序都经 PTY 生效）；teardown 用 node-pty 的无信号 kill 终止 shell（Windows 不支持具名信号）。
- 延后：raw 尾部为有界字节窗口（被裁剪时面板整体重绘），输出走 100ms 拉取轮询而非推送流，全屏程序仅在面板内 xterm 中渲染（宿主滚动条对模型工具仍保持行式）。
