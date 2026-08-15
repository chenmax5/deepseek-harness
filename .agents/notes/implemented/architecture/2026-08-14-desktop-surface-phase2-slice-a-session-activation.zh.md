# Agent Note：桌面版 Phase 2，切片 A——会话激活与 Phase 1 延后项收口

Status: implemented

[English](2026-08-14-desktop-surface-phase2-slice-a-session-activation.md) | 中文

## Problem（问题）

Phase 1（2026-08-14-desktop-surface-phase1-native-shell.md）延后了四项交互：Cmd/Ctrl+1..9 会话切换、命令面板会话跳转、深链的工作区/会话应用——均被"ui-sidebar 需要暴露激活会话服务"这一假设阻塞；另有一个诚实性缺口：面板对 `remote.commands` 的访问会在桌面 profile 启动时使覆盖层崩溃，但因没有任何 E2E 打开过面板而未被发现。

## Decision（决策）

### 不新增服务——runtime 已拥有激活能力

client runtime 已暴露 `ctx.sessions.open(id)`（选择某个已列出会话）、`ctx.sessions.list`（`ObservableSnapshot<SessionListState>`：`ids`/`byId`/`current`，每行含 `displayTitle`/`blank`/`updatedAt`）以及 `ctx.workspaces.startSession(workspaceId?)` / `create({ path })`。ui-workspace 注入的 `open`/`startSession` 只是这些服务的薄闭包。新建 `ctx.sessionActions` 服务会重复既有面，因此 P2-A 在 ui-desktop 中构建纯派生并直接调用服务：

- `packages/client/ui-desktop/src/client/session-switch.ts` —— `sessionSwitchRows(list)` 从结构化 `SessionListLike` 派生 Cmd/Ctrl+1..9 行（host 顺序、排除空白"新建会话"占位行、上限 9、标记当前行）。零依赖、可单测。
- `packages/client/ui-desktop/src/client/actions.ts` —— 动作面新增 `sessions` seam（`list`/`open`/`startSession`/`createWorkspace`）；`runDesktopAction` 现按结构化动作 kind 分派：`activate-session`（1 基索引）、`open-session`（显式 id，未知 id loud 失败）、`deep-link-open`（会话目标等待冷启动列表最多 4s 后打开；工作区经 `createWorkspace` 注册后 `startSession`；无参数仅聚焦）。id 以纯字符串穿过 seam 以保持模块零依赖；接线点再转为带品牌的 `SessionId`/`WorkspaceId`。
- `packages/client/ui-desktop/src/client/index.ts` —— `actionFace` 从 `ctx.sessions`/`ctx.workspaces` 接线（经 runtime Context merge 定型；`connection`/`remote` 按仓库惯例需 cast）；`currentSessionId` 现优先取 store 的真实 `current` 选中而非旧的"列表首项"启发式。

### 结构化菜单动作（协议变更）

菜单/托盘/深链词汇在协议叶中变为结构化联合：`DesktopMenuAction`（`new-session` / `command-palette` / `open-workspace` / `permission-preset` / `activate-session {index}` / `open-session {sessionId}` / `deep-link-open {workspace?, session?}`）。`DesktopRendererBridge.onMenuAction` 现投递对象；`apps/desktop/src/main/menu.ts` 在"会话"子菜单新增 Cmd/Ctrl+1..9 加速器（标签保持通用——主进程不知道标题）；`index.ts` 将解析后的深链作为 `deep-link-open` 动作转发，并在首个窗口加载完成前暂存于 `pendingDeepLink`（冷启动），于 `did-finish-load` 时冲刷。

### 面板启动崩溃（预存在，现已覆盖）

面板注入面读取 `ctx.get('remote').commands` 却未在插件 `inject` 中声明 `remote.commands`，导致 Cordis 在覆盖层挂载时抛出 "cannot get property without inject"——Phase 1 因无测试打开过面板而静默。修复：在代码（`src/client/index.ts`）与 package.json `dsh.client.inject` 元数据中同时声明 `inject = ['remote', 'remote.commands']`；boot graph 随之携带该边。面板还新增了由 seam 驱动的会话跳转分节（`⇥` 标记行、标题过滤、pick 时 `open-session`）。

## Alternatives considered（备选方案）

- **在 ui-workspace 新增 `ctx.sessionActions` 服务**：否决——`ISessions`/`IWorkspaces` 已覆盖激活；新服务是零新增语义的冗余层（M2 拆解中已记录为对其初稿的偏离）。
- **字符串编码动作载荷**（`'activate-session:3'`）：否决——协议是类型优先；结构化联合让载荷随 kind 同行，并在线上漂移时 fail-closed。
- **带真实会话标题的动态菜单标签**：否决——主进程不知道标题；标签保持通用，由渲染端解析目标。

## Consequences（影响）

- Cmd/Ctrl+1..9 在最近非空会话间切换；面板列出会话并可跳转；`dsh://open?workspace=…&session=…` 现会应用其目标（必要时等待冷启动列表）。
- `DesktopRendererBridge.onMenuAction` 签名由 `string` 改为 `DesktopMenuAction`——桌面专属协议面，preload 与 ui-desktop 同步更新。
- E2E 冒烟现通过页面级事件打开面板并断言会话跳转行（原生加速器仍无法由合成输入触达；共享的跳转路径已被覆盖）。
- 顺带修复：`tsconfig.base.json` 缺失三个桌面包的 `paths` 条目（`@deepseek-ai/dsh-*` 通配把 `client/*` 映射到 `packages/client/*/src`，无法拼出 `ui-desktop`），导致 `verify-cordis-config` 失败；三个桌面 README 缺少经审计的 Model Experience 条目（三个包现列入句子白名单，README 采用短格式）。
- 延后：面板模糊排序与 Enter/Escape 之外的键盘导航；原生加速器 E2E 覆盖。
