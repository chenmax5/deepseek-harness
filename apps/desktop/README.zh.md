# `@deepseek-ai/dsh-desktop`

[English](README.md) | 中文

DeepSeek Harness 的 Electron 桌面应用。它把与 `dsh web` 相同的 GUI（完整浏览器插件名单）呈现在原生窗口内，且没有 HTTP 服务器、不监听任何端口：主进程负责窗口、`dsh-app://` 页面协议与 IPC 网关，并把 harness 作为独立宿主进程拉起（`dsh --profile desktop`，即 [`dsh-desktop-app`](../packages/bundle/desktop/README.md) bundle），四象限 RPC 经 `child_process` IPC 承载（[`dsh-client-connection`](../../packages/client/connection/README.md)，`transport: desktop`）。

## 进程模型

- **主进程**（`src/main/`）：窗口生命周期、单实例锁、窗口状态持久化、退出确认（有运行中会话时拦截）、`dsh-app://` 协议（服务构建好的前端与 `/plugins/*` bundle，注入 `__DSH_BOOT__`）、IPC 网关（校验发送方）。
- **宿主进程**（`dsh --profile desktop`，由 `src/main/host-process.ts` 拉起）：整个 harness——会话、代理、工具、审批、持久化。它是独立 Node 进程（`DSH_HOST_NODE` 可覆盖二进制，默认 `node`），退出后按退避策略自动重启；渲染进程无需刷新即可重连（reconnect = rebuild）。
- **渲染进程**（构建好的 [`dsh-web-frontend`](../web/README.md) dist）：客户端插件树；当 preload 桥（`window.dshDesktop`）存在时，其连接载体切换为 `ElectronApiClient`。

## 运行

```sh
pnpm run build          # builds libs, the web dist, and this app
pnpm --filter @deepseek-ai/dsh-desktop run dev   # tsc + tsdown + electron .
pnpm run test:desktop   # build + Playwright Electron smoke (keyless fixture mode)
```

`DSH_DESKTOP_FIXTURE=1` 使页面以 keyless fixture 模式启动（`?fixture=1`），供开发与 e2e 使用。开发期与打包应用中宿主子进程均使用系统 Node；`DSH_HOST_NODE` 可覆盖二进制，内置独立运行时为后续工作（见 [docs/deepseek-harness-desktop-m3.md](../docs/deepseek-harness-desktop-m3.md)）。

## 原生外壳

主进程拥有全部系统表面：托盘（新建会话 / 打开工作区 / 重启后端 / 退出）、应用菜单与快捷键（Cmd/Ctrl+N/O/Shift+N、Cmd/Ctrl+K/Shift+P、Cmd/Ctrl+1..9 会话切换、导出诊断包、检查更新）、审批与回合完成的系统通知、`dsh://open` 深链，以及多窗口模型——关闭窗口隐藏到托盘，只有显式退出路径才停止宿主。桌面凭据保存在 OS 钥匙串（safeStorage 加密，位于 userData 下），经 `@deepseek-ai/dsh-client-credentials-keychain` 提供；目录选择通过 `@deepseek-ai/dsh-client-directory-picker-electron` 使用 Electron 原生对话框。自动更新经 `electron-updater` 对接 GitHub Releases 通道（开发版仅提示）。

## Model Experience（模型体验）

除复用的 Web 表面外无模型可见行为：本应用不新增 prompt 段或工具。[桌面版方位段](../docs/architecture.md#desktop-surface)位于架构总览中。

## Known Limitations and Deferred Work（已知限制与延期工作）

- **需要构建产物** —— 启动前必须具备前端 dist（`build:web`）与 CLI libs（`build:lib`），缺失时 loud 失败。
- **打包（Phase 3）** —— `electron-builder` 目标已配置（NSIS/DMG/AppImage+deb），GitHub Releases 自动更新通道已接线；`build/` 下的图标为生成的占位标记，首个签名发布前替换为正式品牌素材，macOS 签名/公证与 Linux 安装包冒烟需要各自的 CI 平台（见 [docs/deepseek-harness-desktop-m3.md](../docs/deepseek-harness-desktop-m3.md)）。
- **Windows 优先** —— e2e 通道会拉起 GUI，当前在 Windows 上运行。
