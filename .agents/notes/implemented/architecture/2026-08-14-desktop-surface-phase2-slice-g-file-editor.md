# Agent Note: Desktop surface Phase 2, slice G — built-in editor (ui-editor)

Status: implemented

English | [中文](2026-08-14-desktop-surface-phase2-slice-g-file-editor.zh.md)

## Problem

The M2 breakdown scoped P2-G to the built-in editor — the phase's namesake ("editor-level integration"): a file tree, read-only browse, editable editing, and a save path, with the option to replace the system-default open. The repo had the tree primitives (browse lists directories only) but no file-content read/write surface and no editor UI.

## Decision

### New host package `packages/fs/fs-files` (`@deepseek-ai/dsh-fs-files`)

`FsFilesService` (provided as `ctx.fsFiles`) serves the editor's file operations over the filesystem seam, resolved exactly like the tools:

- `read` — one file's full text via `ctx.fs.readText`.
- `write` — one file's full text via `ctx.fs.writeText`; the operator's explicit Save in the editor is the authorization, so the write flows through the same atomic provider machinery the tools use with no re-entry into the approval waterfall (the fs-patch discipline).
- `list` — one directory level via `ctx.fs.listDir` (files and directories, hidden flags), so the client walks the tree one level at a time.

Every method is bounded by the caller's signal and fails with a structured code (`file-not-found` for `FS_NOT_FOUND`, `internal` otherwise).

### New wire methods `host.readFile` / `host.writeFile` / `host.listFiles`

`HostFileRequest = { path, cwd? }` (write adds `content`) → typed responses. The api proxy reaches the service through the optional-composition pattern (`ctx.get('fsFiles')`, like `fsPatch`/`fsSearch`/`terminals`), answering `file-unavailable` when a profile mounts none and mapping the service's `file-not-found`. The full protocol chain ships (contract, schemas, rpc-map, fetch handler + client face, connection fixture with a canned in-memory workspace tree + write recorder).

### New client package `packages/client/ui-editor` (`@deepseek-ai/dsh-client-ui-editor`)

A `conversation.view` tab `editor` (order 25) with a file tree sidebar and a CodeMirror 6 editing surface:

- **Editor selection (DR)**: CodeMirror 6 core (`@codemirror/state`/`view`/`commands`) over Monaco — the plan's lightweight pick; Monaco's bundle weight and worker plumbing did not justify the syntax-highlighting upside for v1. Syntax highlighting is deferred.
- The tree lists the workspace root (the session list's cwd canon) through `host.listFiles`, expanding a directory fetches its children; a file click reads it through `host.readFile` into a fresh CodeMirror view (line numbers, history, standard keymap).
- Editing marks the document dirty (`未保存`), enabling Save; Save writes through `host.writeFile` and reports `已保存`. Failures surface inline.

### Bundle wiring

Base bundle mounts `fs-files` next to `fs-patch`/`fs-search`; the desktop bundle mounts `ui-editor`. The browser profile mounts neither (P2-G targets the desktop surface).

## Alternatives considered

- **Monaco**: rejected for v1 — multi-megabyte bundle plus worker setup against the plan's volume concern; CM6 core delivers editing with a fraction of the weight. Revisit when syntax highlighting / language services are in scope.
- **Plain `<textarea>` editing**: rejected — the plan names a real editor; CM6 core is small enough that the trade-off favored it.
- **Extending the browse picker to list files**: rejected — the directory-browser contract stays; the editor's listing is a distinct capability over the fs seam.

## Consequences

- Sessions can browse, open, edit, and save workspace files in-window with dirty tracking; the tree is one-level-walked so no recursive snapshot cost.
- New wire codes `file-unavailable`/`file-not-found`; the fixture and desktop E2E cover the full journey (editor tab → tree → open `src/main.ts` → CM6 content → type → dirty → Save → `已保存`).
- The editor degrades cleanly without a session cwd (hint, no throw); the api face is structural, preserving client-aggregate type hygiene.
- Deferred: syntax highlighting / language services, deeper tree recursion, staged write mode integration (the mode itself landed as [slice F](2026-08-14-desktop-surface-phase2-slice-f-staged-write-mode.md); wiring this editor's Save into it is separate work), and "open in editor" as the default file-open action.
