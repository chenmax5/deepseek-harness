# `@deepseek-ai/dsh-client-ui-editor`

English | [中文](README.zh.md)

Built-in file editor as a conversation view tab: a file tree sidebar (one directory level at a time through `host.listFiles`, expandable) beside a CodeMirror 6 editing surface. A file click reads it through `host.readFile` into the editor; Save writes the current document through `host.writeFile` — the operator's explicit Save is the authorization, the same direct-write discipline as the diff-review path. The workspace root is the session list's cwd canon. CodeMirror 6 was chosen over Monaco for bundle weight (the plan's lightweight pick); syntax highlighting is deferred. Mounted by the desktop profile ([`dsh-desktop-app`](../../bundle/desktop/README.md)).

## Model Experience

Indirectly, through the operator's edits: the files this editor reads and writes are the same workspace files the model's tools mutate, so an edit made here is immediately visible to the next tool call against the file.

#### KV Cache effect

None directly; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

- **Two-level tree** — v1 expands one directory at a time; deeper branches are deferred.
- **No syntax highlighting / language services** — the CodeMirror core ships without language packs (volume).
- **Full-file save** — Save replaces the whole file; staged write mode (P2-F) is separately reviewed.
