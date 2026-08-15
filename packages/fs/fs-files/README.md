# `@deepseek-ai/dsh-fs-files`

English | [中文](README.zh.md)

Host-side file-content capability for the built-in editor: read one file's full text, write one file, and list one directory level (files and directories) over the filesystem seam (`ctx.fs`), resolved exactly like the tools — the operator's explicit Save in the editor is the authorization, so the write flows through the same atomic provider machinery the tools use, with no re-entry into the approval waterfall. Every method is bounded by the caller's signal and fails with a structured code the api gateway maps onto the wire (`file-not-found` for missing targets, `internal` otherwise).

The service is provided as `ctx.fsFiles` and backs the `host.readFile`/`host.writeFile`/`host.listFiles` gateway methods; the api proxy reaches it lazily, so a profile that does not mount this package serves `file-unavailable` instead. Mounted by the base bundle next to `dsh-fs-patch` and `dsh-fs-search`.

## Model Experience

Indirectly, through the built-in editor the operator drives: the files this service reads and writes are the same workspace files the model's tools mutate, so an operator edit made here is immediately visible to the next tool call against the file.

#### KV Cache effect

None directly; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

- **Full-file reads/writes only** — no streaming, chunked editing, or version-gated saves in v1; the editor's Save replaces the whole file.
- **Listings are one level** — the client walks the tree by issuing per-directory lists; no recursive snapshot.
- **No write approval waterfall** — the operator's Save is the authorization by design (the staged write mode, P2-F, is separately reviewed).
