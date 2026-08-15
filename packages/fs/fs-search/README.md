# `@deepseek-ai/dsh-fs-search`

English | [中文](README.zh.md)

Host-side workspace search backing the codebase `@` reference: a bounded recursive walk over one workspace root returning file/directory matches by base name and slash-relative path (case-insensitive substring). The walk approximates gitignore semantics for v1 — VCS metadata (`.git`/`.hg`/`.svn`/`.bzr`/`CVS`) and `node_modules` are never entered, dot-directories are listed but not recursed (the browser-picker hidden convention) — and is bounded by an examined-entry cap (1,500) plus a result limit (default 25), so a huge tree can never stall the input. Read-only and stateless: every call walks the requested root afresh under the caller's signal, so a query change or disconnect aborts the walk in flight; an unreadable subdirectory is skipped, an unreadable root fails the search.

The service is provided as `ctx.fsSearch` and backs the `host.search` gateway method; the api proxy reaches it lazily, so a profile that does not mount this package serves `search-unavailable` instead. Mounted by the base bundle next to `dsh-fs-patch`.

## Model Experience

Indirectly, through the input-trigger pipeline: the candidates this service returns become the `@file`/`@dir` references a session injects into its prompt, so the model's context is precise without the client ever reading file contents.

#### KV Cache effect

None directly; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

- **Name/path matching only (P2-D2: full-text search)** — file and directory names match the query; file contents are never read.
- **gitignore approximation** — only the fixed skip set above is honored; user `.gitignore` rules and full-text indexing are deferred (P2-D2).
- **File symlinks skipped, directory symlinks not followed** — cycle safety for v1; relative-identity semantics are deferred.
