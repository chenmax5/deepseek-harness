# Agent Note: Desktop surface Phase 2, slice A — session activation and Phase 1 deferrals closed

Status: implemented

English | [中文](2026-08-14-desktop-surface-phase2-slice-a-session-activation.zh.md)

## Problem

Phase 1 (2026-08-14-desktop-surface-phase1-native-shell.md) deferred four interaction items: Cmd/Ctrl+1..9 session switching, command-palette session jumping, and deep-link workspace/session application — all blocked on an "activate-session service" that ui-sidebar was assumed to need — plus honest coverage gaps (the palette's `remote.commands` access crashed the overlay at boot in desktop profiles, unnoticed because no E2E opened the palette).

## Decision

### No new service — the runtime already owns activation

The client runtime already exposes `ctx.sessions.open(id)` (select a listed session), `ctx.sessions.list` (an `ObservableSnapshot<SessionListState>`: `ids`/`byId`/`current`, with `displayTitle`/`blank`/`updatedAt` per row), and `ctx.workspaces.startSession(workspaceId?)` / `create({ path })`. ui-workspace's injected `open`/`startSession` are thin closures over these. A new `ctx.sessionActions` service would duplicate an existing face, so P2-A builds a pure derivation in ui-desktop instead and calls the services directly:

- `packages/client/ui-desktop/src/client/session-switch.ts` — `sessionSwitchRows(list)` derives the Cmd/Ctrl+1..9 rows from a structural `SessionListLike` (host order, blank New-Session placeholders excluded, capped at 9, current row marked). Dependency-free and unit-testable.
- `packages/client/ui-desktop/src/client/actions.ts` — the action face gains a `sessions` seam (`list`/`open`/`startSession`/`createWorkspace`); `runDesktopAction` now switches on the structured action kind: `activate-session` (1-based index), `open-session` (explicit id, unknown ids fail loudly), `deep-link-open` (session waits up to 4s for the cold-boot list, then opens; workspace registers via `createWorkspace` then `startSession`; focus-only otherwise). Ids travel as plain strings through the seam so the module stays dependency-free; the wiring point casts to the branded `SessionId`/`WorkspaceId`.
- `packages/client/ui-desktop/src/client/index.ts` — `actionFace` wires the seam from `ctx.sessions`/`ctx.workspaces` (typed through the runtime Context merge; `connection`/`remote` need casts per repo convention); `currentSessionId` now prefers the store's actual `current` selection over the old first-list-item heuristic.

### Structured menu actions (protocol change)

The menu/tray/deep-link vocabulary became a structured union in the protocol leaf: `DesktopMenuAction` (`new-session` / `command-palette` / `open-workspace` / `permission-preset` / `activate-session {index}` / `open-session {sessionId}` / `deep-link-open {workspace?, session?}`). `DesktopRendererBridge.onMenuAction` now delivers the object; `apps/desktop/src/main/menu.ts` gained a 会话 submenu with Cmd/Ctrl+1..9 accelerators (labels stay generic — the main process does not know titles); `index.ts` forwards parsed deep links as `deep-link-open` actions, parking them in `pendingDeepLink` until the first window finishes loading (cold start) and flushing on `did-finish-load`.

### The palette boot crash (pre-existing, now covered)

The palette's injected face read `ctx.get('remote').commands` without declaring `remote.commands` in the plugin's `inject`, so Cordis threw "cannot get property without inject" at overlay mount — silent in Phase 1 because no test opened the palette. Fixed by declaring `inject = ['remote', 'remote.commands']` in both the code (`src/client/index.ts`) and the package.json `dsh.client.inject` metadata; the boot graph then carries the edges. The palette also gained a session-jump section fed by the seam (`⇥`-marked rows, title filtering, `open-session` on pick).

## Alternatives considered

- **New `ctx.sessionActions` service in ui-workspace**: rejected — `ISessions`/`IWorkspaces` already cover activation; a new service would be a redundant layer with no new semantics (recorded in the M2 breakdown as a deviation from its first draft).
- **String-encoded action payloads** (`'activate-session:3'`): rejected — the protocol is types-first; a structured union keeps payloads with their kinds and fails closed on wire drift.
- **Dynamic-menu labels with real session titles**: rejected — the main process does not know titles; labels stay generic and the renderer resolves the target.

## Consequences

- Cmd/Ctrl+1..9 switches among recent non-blank sessions; the palette lists sessions and jumps; `dsh://open?workspace=…&session=…` now applies its target (waiting for the cold-boot list when needed).
- The `DesktopRendererBridge.onMenuAction` signature changed from `string` to `DesktopMenuAction` — a desktop-only protocol surface, updated in preload and ui-desktop together.
- E2E smoke now opens the palette via the page-level event and asserts session-jump rows (native accelerators stay untestable from synthetic input; the shared jump path is covered).
- Also fixed while here: `tsconfig.base.json` lacked `paths` entries for the three desktop client packages (the `@deepseek-ai/dsh-*` wildcard maps `client/*` to `packages/client/*/src`, which cannot spell `ui-desktop`), failing `verify-cordis-config`; and the three desktop READMEs lacked audited Model Experience entries (the packages are now on the sentence allowlist, READMEs carry the short form).
- Deferred: fuzzy palette ranking and keyboard navigation beyond Enter/Escape; native-accelerator E2E coverage.
