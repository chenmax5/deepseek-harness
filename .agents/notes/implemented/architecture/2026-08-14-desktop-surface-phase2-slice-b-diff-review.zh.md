# Agent Note：桌面版 Phase 2，切片 B——Diff 审阅与逐 hunk 回退

Status: implemented

[English](2026-08-14-desktop-surface-phase2-slice-b-diff-review.md) | 中文

## Problem（问题）

write/edit 工具已产出 `card:'diff'` 视图（`{path, oldText, newText}` hunks），ui-tool 也已通过 `DiffBlock` 只读渲染，但改动一经落盘即为终态：没有接受/拒绝交互，无法撤销模型编辑的某一块，审阅界面也无宿主写入路径可调用。M2 拆解把本切片界定为"逐 hunk 接受/拒绝 + fail-fast 回退"，staged 写模式（P2-F）单列为深度改造点另行评审。

## Decision（决策）

### 面向操作者显式裁决的宿主写入路径：`host.applyPatch`

审阅面需要一次非模型工具调用的宿主变更：操作者的 Reject 即是授权，因此写入按设计绕过审批瀑布，但仍经工具所用的同一套原子 provider 机制。线方法位于 `HostApi`（`applyPatch(request, signal)`，`PatchApplyRequest = { sessionId, hunk, direction: 'apply' | 'revert' }`），由 api proxy 经惰性可选组合提供服务——`ctx.get('fsPatch')`，与网关对 `approval` 既有的可选服务模式相同——profile 未挂载时返回 `patch-unavailable`。

实现位于新宿主包 `packages/fs/fs-patch`（`@deepseek-ai/dsh-fs-patch`），由 base bundle 在 `dsh-tool-fs` 旁挂载：

- 服务 `FsPatchService`（提供为 `ctx.fsPatch`）：经 `ctx.agents.get(sessionId)` → `agent.session.header.cwd` 按会话工作区 cwd 解析 hunk 路径（与工具所用派生一致），读取当前内容、校验基线、经 `ctx.fs` 变更（oldText 型 hunk 走 `editText`，staged 正向建文件走 `writeText`）。
- 漂移 fail-fast：回退时 `newText` 已不存在（文件被改动）则返回 `patch-conflict`，绝不覆盖。新建文件 hunk（`oldText` 为 null）v1 不可回退——fs seam 无删除能力——审阅 UI 对其隐藏 Reject 操作，直接调用时服务返回 `patch-conflict`。
- 包保持 fs 组纯净：自行定义结构化请求类型（`FsPatchRequest`/`FsPatchHunk`/`FsPatchResult`）而非导入协议层；api proxy 的结构化 cast 把线 `PatchApplyRequest` 桥接到它们。

### 审阅面：file-mutation 行的逐 hunk 裁决

`ui-tool` 的 FileMutationRow（`edit`/`write` 键控 toolview）对已落定（settled）调用新增审阅模式：ToolRow 接受 `diffReview` 槽，每个 hunk 渲染一行（路径条 + 接受/拒绝裁决 + 单 hunk DiffBlock）以取代整块 diff。行内持有裁决状态机（`ReadonlyMap<index, 'accepted' | 'rejected'>`、pending 集合与错误行）：

- 拒绝：调用 `host.applyPatch`（`direction: 'revert'`）；成功后该 hunk 从展示中消失并计入汇总；失败则展示错误信息、hunk 保留。
- 接受：标记该 hunk 已定（无服务端动作——改动保留）。
- api client 与会话 id 经 toolview 注入面到达（`ctx.get('connection')`，结构化类型；bundle 对 connection 包无值边）。

### 面板席位（本切片 E2E 时发现）

E2E 暴露出命令面板位于 composer 的 fallback 内，而提问/审批面板会替换该 fallback——每当有待答问题，面板即不可达（冒烟测试随之不稳定）。现改挂 `shell.overlay`（AppFrame 无条件渲染的帧级根列表槽）：全局命令面不应依赖 composer 链的选举状态。面板的会话级动作改由 sessions seam 派生当前会话，而非对话注入的 id。

## Alternatives considered（备选方案）

- **复用 `edit` 工具管线做回退**：否决——工具由模型驱动且需要工具执行上下文；审阅写入由操作者发起，应属宿主 RPC 面。
- **api proxy 直接依赖 `ctx.fs`**：否决——协议包保持无 fs；可选 `fsPatch` 服务保持网关解耦（未挂载的 profile 返回 `patch-unavailable`）。
- **为新建文件回退给 fs seam 加 delete**：否决——为边角场景触及全部后端；记为 v1 限制。
- **面板留在对话 overlay**：E2E 暴露不稳定后否决——composer 会被提问/审批面板合法替换，面板必须保持可达。

## Consequences（影响）

- write/edit 改动现可逐 hunk 审阅并服务端回退；漂移拒绝覆盖；v1 不可回退新建文件。
- `host.applyPatch` 为新增线方法（rpc-map、schema、fetch 载体、fixture 通道），共享词汇新增两个错误码（`patch-unavailable`、`patch-conflict`）。
- 面板移至 `shell.overlay`，Cmd/Ctrl+K 不再受 composer 状态影响；`ui-desktop` 的类型槽导入由 ui-conversation 换为 ui-layout。
- E2E 冒烟现覆盖完整审阅流：展开已落定 edit 行、拒绝一个 hunk、断言 fixture 记录 `host.applyPatch` 且行内报告回退。
- 延后：新建文件回退（需 fs delete）、回退时的沙箱策略升级（操作者裁决即授权，设计如此）。staged 写模式已作为[切片 F](2026-08-14-desktop-surface-phase2-slice-f-staged-write-mode.md)单独落地。
