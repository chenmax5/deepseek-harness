# Agent Note: Desktop surface Phase 2, slice F — staged write mode

Status: implemented

English | [中文](2026-08-14-desktop-surface-phase2-slice-f-staged-write-mode.zh.md)

## Problem

Phase 2's diff review (slice B) lets the operator accept or reject write/edit hunks AFTER the model already wrote them to disk (reject reverts). The staged write mode inverts the order: write-class tools hold the change OFF DISK until the operator approves it — the tool call returns the patch to the UI, and only an explicit Approve lands it through `host.applyPatch(apply)`. The M2 breakdown gated this behind an independent review because it touches the `packages/core/tools` execution pipeline and the fs policy boundary ("approval = explicit user action"); it is opt-in (session-level config, default off) exactly as the plan requires.

## Decision

### A session-level opt-in flag, folded and written like `sandbox/mode`

A new durable session event `tools/staged-writes` (`{enabled: boolean}`) carries the session's staged-write override — log-only (like `approval/*`; never a surface event, never in the model transcript). `effectiveStagedWrites(events)` folds the LAST such event; an absent event means the deployment default (off). `setStagedWrites(session, enabled)` appends the event through the owning agent's session; `host.setStagedWrites` (a new wire method with error code `staged-unavailable` for profiles without the stage store, `session-not-found` for a dead session) serves the toggle to the UI.

### A host-side stage store: `packages/fs/fs-stage` (`ctx.fsStage`)

The new package `@deepseek-ai/dsh-fs-stage` provides `FsStageService` (registered as `ctx.fsStage`), mounted by the base bundle next to `fs-patch` so every profile (web, desktop, headless) carries it:

- `stage(request)` records one hunk per session per path (a re-stage replaces the prior hunk; one pending change per file). The store never applies — only the operator's Approve path writes.
- `list(sessionId)` returns the session's surviving hunks; `discard(sessionId, path?)` removes one or all WITHOUT the dropped report (the operator's Reject path).
- Lifecycle: hunks carry a timestamp and expire after a generous TTL (`ttlMs`, default 1h). Expired hunks are reported dropped and cleared on the next store touch. A disposed agent abandons its session's hunks: a global `internal/dispatch` handler on `agent/disposed` reports them dropped (`fs-stage/dropped` session event, `{paths}`) and clears them. Nothing is ever silently applied.

### The tools route mutations through the store when the flag is on

`write`, `edit` (tool-fs) and `str_replace_editor` each consult `sessionStaged(exec)` — true only when the calling session's fold enables staged writes; agentless calls never stage, and a session exposing no event log (test fakes, agentless projections) is treated as off, so the default path is byte-identical. When on, the tool computes its normal validation and its diff-card hunks, then `stageHunk(ctx, exec, hunk, signal)` records them in `ctx.fsStage` instead of mutating the file. The tool result carries the patch (the output schema gains `staged: true`; write/edit return `{path, operation, before, after, staged}`) and the result text names the awaiting-approval state. Staged mode on but no `fsStage` service mounted fails loud (`staged write mode is on but this profile mounts no fsStage service`) — never a silent fallback to a direct write. Staged tools still run sandbox policy resolution as normal validation.

### Approve reuses slice B's `host.applyPatch(apply)`; Reject is a client-side discard

The forward path needs no new wire surface beyond the toggle: the review UI's Accept calls `host.applyPatch` with `direction: 'apply'` (baseline check + atomic write, `patch-conflict` on drift), and the api proxy clears the staged entry on success (`fsStage.discard(sessionId, path)`, best-effort). Reject simply discards client-side — nothing was written, and the host entry is cleared by TTL or teardown.

### The review face labels and settles staged hunks

`DiffResultView`/`DiffCardModel` gain `staged?: boolean`; `DiffReviewProps` and the review wiring carry it. A staged hunk renders under a "staged — awaiting approval" note with working-state Accept/Reject verdicts; Accept lands the hunk, Reject drops it from the display. Known limitation: a client-side Reject is not host-visible until TTL expiry or session teardown (the drop report).

## Alternatives considered

- **Staging inside the tools only (no store)**: the tools already produce hunks; a staged mode could return the hunk and skip the write per tool. Rejected as the primary design: it duplicates approval semantics per tool instead of centralizing at the provider boundary, and `str_replace_editor`'s apply path differs from `write`/`edit` enough that a shared store keeps the three consistent.
- **A new wire method instead of reusing `host.applyPatch`**: rejected — slice B's `apply` direction is exactly the staged forward path; a duplicate method would fork the drift/conflict semantics.
- **UI-only staging (client pretends the write didn't happen)**: rejected — the host file is already mutated; the review would be a lie.

## Consequences

- With the flag off (default), behavior is byte-identical to today; the review surface still reverts post-hoc.
- With the flag on, no write lands without an explicit operator verdict; `patch-conflict` guards drift; abandoned hunks are reported dropped (`fs-stage/dropped`), never silently applied.
- New wire surface: `host.setStagedWrites` + error code `staged-unavailable`; new session events `tools/staged-writes` and `fs-stage/dropped` (regenerated into the persistence catalog).
- The editor (slice G) is the natural staged review entry point once this lands (its Save currently writes directly; under staged it would produce a reviewable patch instead).
- Verification: fs-stage unit tests (stage/list/discard/TTL/abandon), tool-fs and str_replace_editor integration tests for staged create/overwrite/edit, and a desktop e2e scenario that accepts a staged write through the review face (the keyless assembled-app lane for the desktop surface).

## Risks

- **Staged flag leaks into tool semantics**: a session under staged mode may surprise an operator who expects the model's write to be effective immediately. Mitigation: the flag is visible in the session chrome and the review UI labels staged hunks distinctly.
- **Abandoned staged hunks silently lost**: a crash or session switch before approval could drop intended work. Mitigation: the stage store is session-scoped and reports dropped hunks on teardown/TTL, and the TTL default is generous.
- **Pipeline regression on the default path**: the provider routing could disturb direct-write tools. Mitigation: the flag-off path stays byte-identical (gated by the same tests, and the flag is off by default).
