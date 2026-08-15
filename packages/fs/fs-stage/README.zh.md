# `@deepseek-ai/dsh-fs-stage`

[English](README.md) | 中文

写类工具的 staged 写模式：会话级 opt-in 开关 + 宿主侧暂存库——在操作者批准前把 write/edit hunk **留在盘外**。开关是持久化会话事件（`tools/staged-writes`，与 `approval/policy`、`sandbox/mode` 相同的折叠方式）；会话开启后，`write`/`edit`/`str_replace_editor` 工具把"将写成的 hunk"记录进 `ctx.fsStage` 而非改盘，审阅 UI 的 Accept 经既有 `host.applyPatch` 正向路径（切片 B）落盘。Reject 仅丢弃该 staged hunk——什么都没有写入。

暂存库是会话作用域的记账：条目带时间戳，超过宽松 TTL 即过期，被放弃（TTL 过期或所属 agent 被销毁）时报告为 dropped——绝不静默应用。api proxy 惰性取用该服务，因此未挂载本包的 profile 会返回 `staged-unavailable`。由 base bundle 在 `dsh-fs-patch` 旁挂载。

## 配置

| 键 | 默认值 | 含义 |
|---|---|---|
| `ttlMs` | `3600000` | 未批准 hunk 在被报告 dropped 前可暂存多久。 |

## Model Experience（模型体验）

Indirectly, through the write/edit tool results the store's staged hunks feed: the tool call whose change the operator approves owns the model-visible effect, and this package only records what is later applied or dropped.

#### KV Cache effect（KV 缓存影响）

None directly; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work（已知限制与延期工作）

- **客户端 Reject 对宿主不可见** —— 审阅 UI 的 Reject 把 staged hunk 从视图丢弃；宿主暂存条目由 TTL 或会话销毁时的 dropped 报告清除，而非显式 discard RPC。
