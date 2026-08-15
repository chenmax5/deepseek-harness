# Agent Note: Desktop surface Phase 3, slice B — stability base (crash handling + diagnostic bundle)

Status: implemented

English | [中文](2026-08-14-desktop-surface-phase3-slice-b-stability-base.zh.md)

## Problem

Phase 3 (distribution & ecosystem) needs the stability base before packaging and updates: a crash trail that lands in the harness home, a bounded shell log the host's stderr feeds, and a one-click problem-diagnostic bundle (session logs + settings + logs) with credentials never exported. The main process had none of these — the host child's stderr was inherited straight to the dev console and lost in the packaged app, and a crashed renderer had no recovery path.

## Decision

### Bounded file logging and host-stderr capture

- `logs.ts` (`appendLog`) appends to `<home>/logs/<name>.log` with `.1` rotation past a 2 MiB cap — pure Node so the shell unit tests drive it directly, and logging can never take the shell down (failures surface to stderr only).
- `host-process.ts` pipes the host child's stderr (was `inherit`) and tees each line to `logs/desktop-host.log` plus the parent's stderr (dev console keeps live output); persisted lines are ANSI-stripped (`strip-ansi-cjs`) so the CLI's colorization cannot pollute the log or the diagnostic bundle. The host's own restart/backoff logic is untouched.

### Crash handling

- `crash-handler.ts` (`installCrashHandlers`) routes crash dumps under `<home>/crashes` via `app.setPath('crashDumps', …)` and starts the Electron crash reporter with upload disabled; `render-process-gone` (non-clean) reloads the crashed window so the renderer re-establishes its connection with the (possibly restarted) host; `child-process-gone` records the event. Every event is written to the shell log.

### Problem-diagnostic bundle

- `diagnostics.ts` (`collectDiagnosticBundle(homeDir, zipPath)`) zips the home's support material with `archiver`: the `sessions/`, `logs/`, and `crashes/` trees (depth-capped, deterministic order), `settings.yaml`, and a generated `credentials.md` that reduces `.credentials.yaml` to a **presence summary — ref names only, values never exported** (the OS keychain is untouched). Returns the collected entry list.
- Menu「文件 → 导出诊断包…」opens the native save dialog and writes the zip; failures surface in a message box and the shell log.

### Fixture-lane test hook

The e2e suite drives the collector from the main process (native dialogs are not DOM-reachable): under `DSH_DESKTOP_FIXTURE`, the main entry exposes `__dshDesktopDiagnostics.collect(zipPath)` on the main-process global; the smoke test seeds the temp home, calls it via `electronApp.evaluate`, and asserts the zip contains the seeded session marker + settings + the redacted credentials summary and never the raw credentials file.

## Alternatives considered

- **Keep the host stderr inherited**: rejected — packaged apps lose the trail; the pipe keeps dev live output AND persists it.
- **Zip via a shell-out**: rejected — `archiver` is a pure-JS dependency of the shell only (no core-package touch); no native tooling dependency.
- **Exporting `.credentials.yaml` verbatim**: rejected outright — the bundle is meant to be shareable; presence-only keeps it safe.

## Consequences

- A crashed renderer self-heals (reload), every crash/host-exit event lands in the shell log, and the host's stderr is persisted with bounded rotation — all under `<home>/logs` + `<home>/crashes`, so the diagnostic bundle carries the full failure trail.
- The bundle is one click away (menu) and safely shareable (no credential values); the collector is Electron-free and unit-tested against a temp home tree, and the E2E proves the real main-process path end to end.
- New shell deps: `archiver` (runtime) + `yauzl` (test); no core-package changes.
- Deferred: crash-dump upload (no server yet), renderer-side crash toast, and installer-side packaging of the crash-dumps path (M3-A) — the app now creates `<home>/crashes` at startup itself, so the packaged app needs no installer step for the dumps directory.
