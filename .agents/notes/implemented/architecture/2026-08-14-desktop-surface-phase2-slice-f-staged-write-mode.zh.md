# Agent Note：桌面版 Phase 2，切片 F——staged 写模式

Status: implemented

[English](2026-08-14-desktop-surface-phase2-slice-f-staged-write-mode.md) | 中文

## Problem（问题）

Phase 2 的 diff 审阅（切片 B）允许操作者在模型**已写盘之后**接受/拒绝 write/edit hunk（拒绝即回退）。staged 写模式把顺序反过来：写类工具在操作者批准前**不落盘**——工具调用返回 patch 给 UI，只有显式批准才经 `host.applyPatch(apply)` 落盘。M2 拆解为此设了独立评审门槛：它触及 `packages/core/tools` 执行管线与 fs 策略边界（"放行 = 显式用户动作"）；功能为 opt-in（会话级配置，默认关闭），严格符合计划要求。

## Decision（决策）

### 会话级 opt-in 开关，折叠与写入方式同 `sandbox/mode`

新的持久会话事件 `tools/staged-writes`（`{enabled: boolean}`）承载会话的 staged 写覆盖——仅日志（同 `approval/*`；绝不作为 surface 事件、绝不进模型转录）。`effectiveStagedWrites(events)` 折叠**最近一条**该事件；事件缺席即部署默认（关）。`setStagedWrites(session, enabled)` 经属主 agent 的会话追加该事件；`host.setStagedWrites`（新线方法，错误码 `staged-unavailable` 覆盖未挂载 stage store 的 profile，`session-not-found` 覆盖会话已死）向 UI 提供切换。

### 宿主侧 stage store：`packages/fs/fs-stage`（`ctx.fsStage`）

新包 `@deepseek-ai/dsh-fs-stage` 提供 `FsStageService`（注册为 `ctx.fsStage`），由 base bundle 在 `fs-patch` 旁挂载，使每个 profile（web、desktop、headless）都携带：

- `stage(request)` 按会话、按路径各记录一个 hunk（重复 stage 覆盖先前 hunk；每文件仅一个待决变更）。store 绝不应用——只有操作者的 Approve 路径会写。
- `list(sessionId)` 返回该会话存活的 hunks；`discard(sessionId, path?)` 移除一个或全部且**不**产生 dropped 报告（操作者的 Reject 路径）。
- 生命周期：hunks 带时间戳，超时后按宽松 TTL（`ttlMs`，默认 1 小时）过期；过期 hunk 在下次触碰 store 时报告 dropped 并清除。agent 被 dispose 即放弃其会话的 hunks：全局 `internal/dispatch` 处理器监听 `agent/disposed`，报告 dropped（会话事件 `fs-stage/dropped`，`{paths}`）并清除。任何情况下都不静默应用。

### 开关开启时工具经 store 路由变更

`write`、`edit`（tool-fs）与 `str_replace_editor` 各自读取 `sessionStaged(exec)`——仅当调用会话的折叠启用 staged 写时为真；无 agent 的调用绝不 stage，不暴露事件日志的会话（测试假件、无 agent 投影）视为关闭，因此默认路径逐字节不变。开启时，工具执行正常校验并产出 diff-card hunks，然后 `stageHunk(ctx, exec, hunk, signal)` 把它们记入 `ctx.fsStage` 而非改写文件。工具结果携带 patch（输出 schema 新增 `staged: true`；write/edit 返回 `{path, operation, before, after, staged}`），结果文本指明"待批准"状态。staged 开启但未挂载 `fsStage` 服务时大声失败（`staged write mode is on but this profile mounts no fsStage service`）——绝不静默回退为直写。staged 工具仍按普通校验走沙箱策略解析。

### 批准复用切片 B 的 `host.applyPatch(apply)`；拒绝是客户端侧丢弃

正向路径除开关外无需新 wire 面：审阅 UI 的 Accept 调用 `host.applyPatch` 且 `direction: 'apply'`（基线校验 + 原子写，漂移 `patch-conflict`），api proxy 成功后清除 staged 条目（`fsStage.discard(sessionId, path)`，尽力而为）。Reject 直接在客户端丢弃——本就未写盘，宿主条目由 TTL 或拆除清除。

### 审阅面标记并定案 staged hunks

`DiffResultView`/`DiffCardModel` 新增 `staged?: boolean`；`DiffReviewProps` 与审阅接线携带它。staged hunk 以"staged — awaiting approval"标注渲染，带工作中状态的 Accept/Reject 裁决；Accept 落盘，Reject 从展示中移除。已知限制：客户端侧 Reject 在 TTL 到期或会话拆除（dropped 报告）前对宿主不可见。

## Alternatives considered（备选方案）

- **仅在工具内 staging（无 store）**：工具本已产出 hunks，staged 模式可逐工具返回 hunk 并跳过写入。否决作为主设计：逐工具复制审批语义而非在 provider 边界集中；且 `str_replace_editor` 的 apply 路径与 `write`/`edit` 差异足以让共享 store 保持三者一致。
- **新增 wire 方法而非复用 `host.applyPatch`**：否决——切片 B 的 `apply` 方向正是 staged 正向路径；重复方法会分叉漂移/冲突语义。
- **仅 UI 层 staging（客户端假装未写入）**：否决——宿主文件已被改写；审阅是谎言。

## Consequences（影响）

- 开关默认关闭时行为与今天逐字节一致；审阅面仍支持事后回退。
- 开关开启时，无显式操作者裁决不落盘；`patch-conflict` 守护漂移；被放弃的 hunk 报告 dropped（`fs-stage/dropped`），绝不静默应用。
- 新增 wire 面：`host.setStagedWrites` + 错误码 `staged-unavailable`；新增会话事件 `tools/staged-writes` 与 `fs-stage/dropped`（已重生成进持久化目录）。
- 编辑器（切片 G）成为本功能落地后的自然 staged 审阅入口（其 Save 现为直写；staged 下将产出可审阅 patch）。
- 验证：fs-stage 单元测试（stage/list/discard/TTL/放弃）、tool-fs 与 str_replace_editor 对 staged create/覆盖/edit 的集成测试，以及桌面 e2e 场景"经审阅面接受 staged write"（桌面面的无密钥组装应用通道）。

## Risks（风险）

- **staged 开关渗入工具语义**：staged 模式下的会话可能让期望模型写立即生效的操作者困惑。缓解：开关在会话 chrome 可见，审阅 UI 对 staged hunk 明确标记。
- **被放弃的暂存 hunk 静默丢失**：批准前崩溃或切换会话可能丢掉预期工作。缓解：stage store 会话作用域，拆除/TTL 时报告 dropped 的 hunk，TTL 默认宽松。
- **默认路径的管线回归**：provider 路由可能扰动直写工具。缓解：关路径逐字节不变（同一测试门禁守护，且开关默认关）。
