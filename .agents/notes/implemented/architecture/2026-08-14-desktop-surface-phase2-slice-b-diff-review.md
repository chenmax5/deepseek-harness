# Agent Note: Desktop surface Phase 2, slice B — diff review with per-hunk revert

Status: implemented

English | [中文](2026-08-14-desktop-surface-phase2-slice-b-diff-review.zh.md)

## Problem

The write/edit tools already emitted `card:'diff'` views (`{path, oldText, newText}` hunks) and ui-tool already rendered them read-only through `DiffBlock`, but the change was final: there was no accept/reject interaction, no way to undo one hunk of a model edit, and no host write path a review surface could call. The M2 breakdown scoped this slice to per-hunk accept/reject with fail-fast revert, leaving the staged write mode (P2-F) as a separately reviewed deep change.

## Decision

### A host write path for the operator's explicit verdict: `host.applyPatch`

The review surface needs a host mutation that is not a model tool call: the operator's Reject IS the authorization, so the write bypasses the approval waterfall by design but still flows through the same atomic provider machinery the tools use. The wire method lives on `HostApi` (`applyPatch(request, signal)` with `PatchApplyRequest = { sessionId, hunk, direction: 'apply' | 'revert' }`), served by the api proxy via a lazily-resolved optional composition — `ctx.get('fsPatch')`, the same optional-service pattern the gateway already uses for `approval` — returning `patch-unavailable` when the profile mounts none.

The implementation is a new host package `packages/fs/fs-patch` (`@deepseek-ai/dsh-fs-patch`), mounted by the base bundle next to `dsh-tool-fs`:

- Service `FsPatchService` (provided as `ctx.fsPatch`) resolves the hunk's path against the session workspace cwd (via `ctx.agents.get(sessionId)` → `agent.session.header.cwd` — the same derivation the tools use), reads the current content, verifies the baseline, and mutates through `ctx.fs` (`editText` for oldText-backed hunks, `writeText` for the staged apply-create path).
- Drift is fail-fast: a revert whose `newText` is no longer present (the file moved on) answers `patch-conflict` and never overwrites. Created-file hunks (`oldText` null) are not revertible in v1 — the fs seam has no delete — so the review UI hides their Reject affordance and the service answers `patch-conflict` if asked directly.
- The package stays fs-group-clean: it defines its own structural request types (`FsPatchRequest`/`FsPatchHunk`/`FsPatchResult`) instead of importing the protocol layer; the api proxy's structural cast bridges the wire `PatchApplyRequest` to them.

### The review surface: per-hunk verdicts in the file-mutation row

`ui-tool`'s FileMutationRow (the keyed `edit`/`write` toolview) gains a review mode for SETTLED calls: ToolRow accepts a `diffReview` slot that renders one row per hunk (path bar + Accept/Reject verdicts + a single-hunk DiffBlock) instead of the plain whole-diff block. The row owns the verdict state machine (`ReadonlyMap<index, 'accepted' | 'rejected'>`, a pending set, and an error line):

- Reject calls `host.applyPatch` with the hunk and `direction: 'revert'`; on ok the hunk drops from the display and a summary counts the reverts; on error the message surfaces and the hunk stays.
- Accept marks the hunk settled (no server action — the change stays).
- The api client and session id arrive through the toolview's inject face (`ctx.get('connection')`, structural typing; the bundle keeps no value edge to the connection package).

### The palette seat (found while E2E-ing this slice)

The E2E exposed that the command palette lived inside the composer's fallback, which the question/approval overlay replaces — the palette became unreachable (and the smoke test flaky) whenever a question was pending. It now rides `shell.overlay`, the frame-wide root list slot AppFrame renders unconditionally: a global command surface must not depend on the composer chain's election state. The palette's session-scoped actions derive the current session from the sessions seam instead of a conversation-injected id.

## Alternatives considered

- **Reuse the `edit` tool pipeline for the revert**: rejected — tools are model-driven and need a tool-execution context; the review write is operator-initiated and belongs on the host RPC face.
- **`ctx.fs` dependency in the api proxy**: rejected — the protocol package stays fs-free; the optional `fsPatch` service keeps the gateway decoupled (profiles without the package answer `patch-unavailable`).
- **Adding delete to the fs seam for created-file reverts**: rejected — touches every backend for a corner case; documented as a v1 limit instead.
- **Keeping the palette in the conversation overlay**: rejected after the E2E flake — the composer is legitimately replaced by question/approval panels, and the palette must stay reachable.

## Consequences

- Write/edit changes are now reviewable per hunk with server-side revert; drift refuses to overwrite; created files are not revertible in v1.
- `host.applyPatch` is a new wire method (rpc-map, schemas, fetch carrier, fixture lane) with two new error codes (`patch-unavailable`, `patch-conflict`) in the shared vocabulary.
- The palette moved to `shell.overlay`, making Cmd/Ctrl+K deterministic regardless of composer state; `ui-desktop` swapped its type-only slot import from ui-conversation to ui-layout.
- E2E smoke now exercises the full review flow: expand a settled edit row, reject one hunk, assert the fixture recorded `host.applyPatch` and the row reports the revert.
- Deferred: created-file revert (needs fs delete), sandbox-policy escalation on revert (the operator's verdict is the authorization by design). Staged write mode landed separately as [slice F](2026-08-14-desktop-surface-phase2-slice-f-staged-write-mode.md).
