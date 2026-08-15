# `@deepseek-ai/dsh-fs-stage`

English | [中文](README.zh.md)

Staged write mode for the write-class tools: the per-session opt-in flag and the host-side store that holds write/edit hunks OFF DISK until the operator approves. The flag is a durable session event (`tools/staged-writes`, folded like `approval/policy` and `sandbox/mode`); when a session enables it, the `write`/`edit`/`str_replace_editor` tools record their would-be hunk in `ctx.fsStage` instead of mutating the file, and the review UI's Accept lands it through the existing `host.applyPatch` forward path (slice B). Reject simply discards the staged hunk — nothing was written.

The store is session-scoped bookkeeping: entries carry a timestamp, expire after a generous TTL, and are reported dropped (never silently applied) when abandoned — on TTL expiry or when the owning agent is disposed. The api proxy reaches the service lazily, so a profile that does not mount this package answers `staged-unavailable` instead. Mounted by the base bundle next to `dsh-fs-patch`.

## Config

| Key | Default | Meaning |
|---|---|---|
| `ttlMs` | `3600000` | How long a staged-but-unapproved hunk may sit before it is reported dropped. |

## Model Experience

Indirectly, through the write/edit tool results the store's staged hunks feed: the tool call whose change the operator approves owns the model-visible effect, and this package only records what is later applied or dropped.

#### KV Cache effect

None directly; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

- **Client-side reject is not host-visible** — the review UI's Reject drops the staged hunk from view; the host store entry is cleared by the TTL or session teardown drop report rather than an explicit discard RPC.
