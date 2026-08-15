# `@deepseek-ai/dsh-client-ui-desktop`

[English](README.md) | 中文

桌面壳集成插件（浏览器半）：监听壳广播的原生菜单/托盘/深链动作（`window.dshDesktop.onMenuAction`——新建会话、打开工作区、切换权限预设、Cmd/Ctrl+1..9 切换会话）并经由 api 客户端与 sessions/workspaces 服务执行，同时在对话输入区渲染命令面板（Cmd/Ctrl+K）覆盖层——动作列表之外还带由会话 store 驱动的会话跳转分节。深链（`dsh://open?workspace=…&session=…`）以 `deep-link-open` 动作到达：注册工作区并打开会话（冷启动列表未就绪时等待）。仅由 desktop profile（[`dsh-desktop-app`](../../bundle/desktop/README.md)）挂载。

## Model Experience（模型体验）

None, as this browser-side UI plugin layer registers no prompt, tool schema, or result of its own — the actions it triggers (new session, open workspace, permission preset, session switching, deep-link application) route through the connection's api client and the sessions/workspaces services, whose host packages own every model-visible effect.

#### KV Cache effect（KV 缓存影响）

None directly; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work（已知限制与延期工作）

- **面板为最小列表** —— 无模糊排序，除 Enter/Escape 外无键盘导航。
- **原生加速器无 e2e 覆盖** —— Cmd/Ctrl+1..9 是 Electron 菜单加速器，合成输入无法触达；它们与面板共用的会话跳转路径已由冒烟测试覆盖。
