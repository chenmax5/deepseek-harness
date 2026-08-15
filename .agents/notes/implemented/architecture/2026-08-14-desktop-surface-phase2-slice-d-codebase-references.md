# Agent Note: Desktop surface Phase 2, slice D — codebase @ references (ui-codebase)

Status: implemented

English | [中文](2026-08-14-desktop-surface-phase2-slice-d-codebase-references.zh.md)

## Problem

The input-trigger `@` pipeline had reference sources for subagents, but no way to reference workspace files: `host.listDirectory` lists directories only (the browse capability's `directoryRow` drops files), so a file/directory candidate feed needed a dedicated host surface. The M2 breakdown scoped P2-D to name/path matching (full-text search deferred to P2-D2) with `@file`/`@dir` references injected as `<file>rel/path</file>`.

## Decision

### New host package `packages/fs/fs-search` (`@deepseek-ai/dsh-fs-search`)

`FsSearchService` (provided as `ctx.fsSearch`) is a stateless, read-only bounded recursive walk over one workspace root:

- Matching is a case-insensitive substring check over each entry's base name and its slash-relative path; an empty query browses shallowly in walk order.
- Gitignore-approximate skip rules for v1: VCS metadata (`.git`/`.hg`/`.svn`/`.bzr`/`CVS`) and `node_modules` are never entered nor listed; hidden directories are listed but not recursed (the browser-picker hidden convention).
- Bounds: an examined-entry cap (1,500) plus a result limit (default 25), flagging `truncated` when either cuts the walk — a huge tree can never stall the input.
- The caller's signal stops the walk in flight (query change / disconnect); an unreadable subdirectory is skipped, an unreadable root fails with `search-failed`.

### New wire method `host.search`

`HostSearchRequest = { root, query, limit? }` → `{ items: [{ path, name, type: 'file' | 'directory', relative }], truncated }`. The api proxy reaches the service through the optional-composition pattern (`ctx.get('fsSearch')`, like `fsPatch`/`terminals`), answering `search-unavailable` when a profile mounts none and mapping the service's `search-failed`. The whole protocol chain ships: `api/host.ts` contract, `host.schema.ts` wire schemas, rpc-map, fetch handler + client face, and the connection fixture (a canned workspace file list with a call recorder).

### New client package `packages/client/ui-codebase` (`@deepseek-ai/dsh-client-ui-codebase`)

An `@` source named `codebase` over the session's workspace root (the session list's `cwd` canon, via `sessions.list.getSnapshot().byId[id].cwd`):

- `candidates` call `host.search` (structural `HostSearchApiFace`, cast at the single `ctx.get('connection')` injection point — the bundle keeps no value edge to the connection package) and map hits to menu rows named by relative path with a file/directory description.
- Pick returns a `ReferenceInsert` chip (label/clipboard = the relative path) whose codec serializes to `<file>rel/path</file>` — the injected-context form the host agent can resolve back to a path. Serialization failure blocks the send (never a silent downgrade to the clipboard).
- The last-search match roll is cached per session as the synchronous `lexicon`; a session-list change (workspace switch) invalidates it through `subscribeLexicon`, so chip decoration never triggers a fetch on the render path.
- The `slash.menu` locale gained the `codebase` group label (zh/en) so the group renders a proper title.

### Bundle wiring

Base bundle mounts `fs-search` next to `fs-patch`; the desktop bundle mounts `ui-codebase`. The browser profile mounts neither (P2-D targets the desktop surface).

## Alternatives considered

- **Client-side recursion over `host.listDirectory`**: rejected — the browse face lists directories only, so file candidates were impossible without a host change anyway, and a per-directory RPC walk would be chatty.
- **Plain-text references without chips**: rejected — the chip + codec path gives the model-form serialization on submit while the draft stays human-readable; the plain-text path (used by subagent references) can't carry a distinct model form.
- **Full-text search / real `.gitignore` / symbol index**: deferred — P2-D2 explicitly; the fixed skip set plus bounded walk covers the v1 acceptance (name/path matching with ignore-approximate rules, truncation, no input stalls).

## Consequences

- Sessions can reference workspace files/dirs through `@`, injecting precise context with no client-side file reads and no unrelated-file prompt cost.
- New wire codes `search-unavailable`/`search-failed`; the fixture and desktop E2E cover the full journey (open session → `@src` → pick `src/main.ts` → chip → send → rendered `<file>src/main.ts</file>` in the user message).
- The codebase source degrades safely without a `connection` or without a session `cwd` (no candidates, never a throw); the api face stays structural, preserving client-aggregate type hygiene.
- Deferred: full-text search, real `.gitignore` rules, symbol indexing (`@symbol`), and candidate-ranking heuristics (P2-D2+).
