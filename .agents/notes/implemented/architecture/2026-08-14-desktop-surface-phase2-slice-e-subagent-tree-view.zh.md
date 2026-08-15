# Agent Note：桌面版 Phase 2，切片 E——子代理并行视图（ui-subagent 树标签）

Status: implemented

[English](2026-08-14-desktop-surface-phase2-slice-e-subagent-tree-view.md) | 中文

## Problem（问题）

会话头部的子代理目录动作已提供弹出式树，但没有持久的会话内并行子代理视图：没有展示森林、逐节点状态、可展开分支、以及从已结束子代理一键跳到其记录的对话标签。M2 拆解把 P2-E 界定为复用 trajectory/子代理事件数据的对话布局面板 + 结果导航。

## Decision（决策）

### 完全由会话 store 供数的对话视图标签

无新 RPC、无宿主改动：逐父会话的子代理目录已随会话 store（`sessions.list` 快照的 `subagentsByParent`，经 `sessions.refreshSubagents` 刷新），运行中后代总数来自既有血缘索引（基于会话摘要的 `indexSubagentDescendants`）。新 `subagent-tree` 视图标签（`conversation.view` 条目，order 15，位于 `ui-subagent`）因此与 ui-trajectory 标签一样是纯读者。

### 树派生与面板

- `deriveSubagentForest(root, catalogs, expanded, summaries)`（纯函数，`subagent-tree.ts`）把森林投影为前序行列表：每行携带子代理的 label、mode、activity、分支标志、深度以及血缘后代/运行中计数；诊断以独立行渲染；尚未拉取目录的分支暂不贡献行。
- `SubagentTree` 渲染行：运行/静默状态点、模式标签、可展开分支箭头、运行中后代徽章；挂载/会话切换时拉取根目录，按需拉取每个展开分支的目录；点击子代理经标准子代理导航（`sessions.openSubagent`）打开其记录——与目录动作相同的「结果跳转」路径。

### Fixture 与 E2E

connection fixture 的 `subagents.list` 现为常驻会话提供罐头并行工作目录（一个带子级的运行中可继续分支 + 一个已结束的一次性任务）。桌面 E2E 打开会话、切到 子代理 标签、断言两行连同状态点渲染，并跳转到一次性子代理——只读 composer 接管（「一次性子代理记录」）证明记录导航已落地。

## Alternatives considered（备选方案）

- **为子代理进度新增宿主事件流**：否决——逐父目录快照已携带 activity 与血缘；推送流会重复会话 store 已持有的状态。
- **复用头部弹出**：否决——P2-E 需要与 trajectory/terminal 并列的持久、可标签寻址表面，而非又一个弹窗；弹窗保留为紧凑入口。
- **挂载即全量递归拉取**：否决——面板只拉根与展开分支（按会话 store 的逐父目录生命周期惰性进行）。

## Consequences（影响）

- 会话获得持久的子代理森林标签（状态与运行中计数），并支持一键记录跳转；头部目录动作零改动（零回归）。
- 视图是会话 store 的纯读者——无新协议、无宿主改动、浏览器安全；locale 新增局限在 `subagent` 命名空间。
- Fixture + E2E 覆盖：树渲染（label/状态）、分支展开拉取、结果跳转导航。
- 延后：逐子代理的实时进度增量（推送流）、逐节点时长、跨会话聚合（均为 P2-D2 式后续）。
