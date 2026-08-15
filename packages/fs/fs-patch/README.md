# `@deepseek-ai/dsh-fs-patch`

English | [中文](README.zh.md)

Diff-patch write path for the review UI: applies or reverts one write/edit tool hunk over the filesystem seam (`ctx.fs`), resolved against the session's workspace cwd exactly like the tool call that produced it. The operator's explicit accept/reject in the UI is the authorization, so this service mutates the file directly through the same atomic provider machinery the tools use — no re-entry into the approval waterfall. Drift is fail-fast: a file whose content no longer matches the hunk baseline is never overwritten.

The service is provided as `ctx.fsPatch` and backs the `host.applyPatch` gateway method; the api proxy reaches it lazily, so a profile that does not mount this package serves `patch-unavailable` instead. Mounted by the base bundle next to `dsh-tool-fs`.

## Model Experience

Indirectly, through the write/edit tool hunks this service applies or reverts over the filesystem seam: the tool call whose change the operator rejects owns the model-visible effect, and this package's revert restores the file to the state before that call.

#### KV Cache effect

None directly; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

- **Created-file hunks are not revertible in v1** — the fs seam has no delete; the review UI hides the Reject affordance for hunks whose `oldText` is null and this service answers `patch-conflict` if asked directly.
- **No sandbox-policy waterfall** — the operator's Reject is the authorization by design; the write still passes through the provider's confining root and atomic machinery.
