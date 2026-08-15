# `@deepseek-ai/dsh-client-ui-codebase`

English | [中文](README.zh.md)

Codebase `@` reference source for the input-trigger pipeline: typing `@` shows file/directory candidates from `host.search` over the session's workspace root (the session list's cwd canon), filtered by name and relative path. Picking a candidate inserts a reference chip whose model serialization is `<file>rel/path</file>` — the injected-context form the host agent can resolve back to a path, so the model gets precise context without the client ever reading file contents. The candidate roll is cached per session for synchronous chip decoration and invalidated whenever the session list changes (workspace switch). Mounted by the desktop profile ([`dsh-desktop-app`](../../bundle/desktop/README.md)); the browser profile does not mount the source.

## Model Experience

Indirectly, through the input-trigger pipeline: each picked reference serializes into the outgoing prompt as `<file>rel/path</file>`, so the model receives explicit, precise context with no prompt-size cost from unrelated files.

#### KV Cache effect

None directly; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

- **Name/path matching only** — candidates come from `host.search`, which matches file and directory names (full-text search is P2-D2).
- **Synchronous lexicon is last-search warm** — chip decoration catches up on the next interaction after a workspace change.
