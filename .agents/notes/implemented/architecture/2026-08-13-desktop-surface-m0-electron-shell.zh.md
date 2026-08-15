# Agent Note: 桌面表面 M0 —— Electron 壳、自定义页面协议与 IPC 载体

Status: implemented

[English](2026-08-13-desktop-surface-m0-electron-shell.md) | 中文

## Problem

`dsh web` 通过 HTTP 提供 GUI；桌面表面需要同一 GUI 以原生窗口呈现，且不监听端口、不依赖浏览器。[GUI 分层笔记](2026-07-19-gui-layering-and-rpc-protocol.md) 预留了席位：Electron 壳应复用 web 客户端包，经 IPC fetch 载体（"只需换 doFetch，约定/基类零改"）。M0 兑现该席位：`@deepseek-ai/dsh-desktop`（Electron 主进程 + preload）、`desktop` profile（`@deepseek-ai/dsh-desktop-app` bundle）、`@deepseek-ai/dsh-client-connection` 内的桌面传输（宿主桥 + `ElectronApiClient`），以及一个无 webserver 的 `dsh-app://` 页面协议来服务构建好的前端与 `/plugins/*` bundle。

## Decision

### 进程模型：harness 作为独立 Node 子进程运行

Electron 主进程只做系统面（窗口、单实例、窗口状态、退出确认、协议、IPC 网关）。它用 stdio `ipc` 以 `child_process` 拉起 `dsh --profile desktop`，Windows 上隐藏子进程控制台（`windowsHide`，打包 GUI 绝不弹出 node 终端窗口），二进制可用 `DSH_HOST_NODE` 覆盖（默认 `node`）。理由：崩溃隔离并可自动重启（渲染进程经既有 `ConnectionController` 退避重连），且 Node 版本不受 Electron 内置运行时约束（harness engines 要求 `^22.19 || >=24`；开发期用系统 Node，打包期内置独立运行时）。宿主即既有 profile 启动：desktop = base + web-app + desktop-app bundle 层，不重实现任何 harness 能力。

### 传输：dsh-client-connection 内的桌面载体

connection 行的 `transport: desktop` 选择桌面传输；`http` 仍是默认。宿主侧（[`src/desktop-bridge.ts`](../../../../packages/client/connection/src/desktop-bridge.ts)）用与 HTTP 路径相同的网关（`toFetchHandler(apiProxy)` + 特权方法门语义）在 `DesktopChannel` 抽象之上组合（真实实现走 `child_process` IPC，测试注入内存假件）。它把 mux/host 流泵为 `frame` 消息，并从 `ctx.clientModules`（`graph()` / `clientPath()`）应答 `boot`/`bundle` 拉取。浏览器侧（[`src/client/electron-api-client.ts`](../../../../packages/client/connection/src/client/electron-api-client.ts)）子类化 `AbstractApiClient`，只换 `doFetch`（经 preload 桥 `window.dshDesktop`）与 `openMux`/`openHost` 流订阅；泛型 RPC 通道（`createWebConnectionRpc`）为此新增可注入传输。协议不变量、zod 校验、rpcId 纪律原样未动——预留席位已兑现。

消息词汇表是新的共享叶子 `@deepseek-ai/dsh-host-apiproxy/api/desktop`（main↔host 消息与 `DesktopRendererBridge` preload 面的浏览器安全类型），宿主应用与客户端包跨聚合边界都可引用。

### 页面协议：`dsh-app://`，而非 `file://`

早期分层笔记预期 Electron 经 `file://` 加载构建文件并把 fetch 载体放在 IPC 上。`file://` 给出不透明 origin，且破坏绝对资源路径与脚本加载；特权自定义 scheme（`dsh-app://`，注册为 `standard` + `secure` + `supportFetchAPI` + `corsEnabled`）提供真实 origin（localStorage、可加 CSP）、原样服务 vite dist（默认 base）、注入 `__DSH_BOOT__`（web 载体 index tap 的镜像——注入助手因 host/client 聚合边界而复制，由协议测试钉住），并经 IPC 从宿主服务 `/plugins/<id>/client.js`（+ `.map`）。渲染进程的 API 流量绝不经过该协议——`ElectronApiClient` 把所有 `ClientRequest` 走 IPC 桥。这满足笔记意图（无 HTTP 服务器、无端口），且 origin 模型严格更优。

### webserver 在桌面 profile 需要服务而不需要 HTTP 处改为可选

两个包此前静态依赖 `webServer`，但桌面 profile 需要的是它们的服务而非路由：`dsh-client-connection`（浏览器插件扫描需要该条目挂载；路由仅在 webserver 存在时挂载）与 `dsh-client-modules`（桌面壳需要 `graph()`/`clientPath()`，而非 bundle 路由）。两者都改为运行时 `ctx.inject(['webServer'], ...)`，使 web profile 行为逐字节不变，而桌面 profile 可在无 HTTP 情况下挂载。

## Alternatives considered

- **宿主跑在 Electron 主进程或 `utilityProcess` 内**：拒绝——两者都与 Electron 内置 Node 耦合（engines 冲突），主进程也会失去崩溃隔离；子进程模型完全复用 `dsh --profile` 启动路径。
- **`file://` + 相对 base 构建 + loader fetch 覆盖**：拒绝——origin 不透明、资源路径脆弱、还要动模块加载器接缝；自定义协议保持构建产物原样。
- **回环 HTTP（Electron 当浏览器壳）**：拒绝——会打开监听端口、渲染进程落在真实 HTTP origin 上，违背无端口隐私意图。
- **独立 `dsh-host-desktop-bridge` 包**：拒绝——host 侧 TS 包不得导入 client 组包（双聚合边界），且桌面传输本就是 connection 的职责；桥作为同一包内的连接包面实现。

## Consequences

- 桌面表面复用整个 web 客户端树；M0 验收即"同一 GUI，无端口"：Playwright Electron 冒烟启动真实应用 + 真实宿主（fixture 模式），等待三栏 frame 稳定。
- `transport` 是部署配置：桌面部署若将来挂载 webserver 仍可回退 `http`，web 表面不受影响。
- 已接受的代价：boot 图注入助手有复制（聚合边界）、`dsh-app://` 协议处理器为 Electron 专属、桌面 e2e 通道拉起 GUI（当前在 Windows 上验证）。
- 延期：托盘/菜单/深链/通知/钥匙串（Phase 1）、编辑器/diff/终端/代码库（Phase 2）、打包/更新（Phase 3）；`app:desktop-surface` 方位段；boot 图注入的共享叶子归宿。
