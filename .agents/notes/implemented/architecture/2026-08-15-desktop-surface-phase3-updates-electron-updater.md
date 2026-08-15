# Agent Note: Desktop surface Phase 3, updates — electron-updater wiring

Status: implemented

English | [中文](2026-08-15-desktop-surface-phase3-updates-electron-updater.zh.md)

## Problem

Phase 3 (distribution & ecosystem) ships updates. The shell's `electron-builder.yml` configured the GitHub Releases publish channel from M0, but nothing consumed it: the packaged app had no update check, no download flow, and no install-on-quit, and the menu offered no update surface. The stability base (slice B) established the shell log the updater's events should feed.

## Decision

### Main-process updater module (`src/main/updater.ts`)

`installUpdater(logDir, windows)` wires `electron-updater` inside packaged builds only: `autoDownload: true`, events (`checking-for-update`, `update-available`, `update-not-available`, `error`, `update-downloaded`) append to the shell log (`logs/desktop.log`), and the three user-visible states surface as message boxes anchored to the first live window. It returns the `checkForUpdates` action the menu item calls; outside packaged builds the action shows a dev-build notice instead of invoking electron-updater (dev has no `app-update.yml`).

The report vocabulary is a pure function in `src/main/updater-report.ts` (`reportForUpdate(event, version)` → `{title, detail}` or `undefined` for log-only events), electron-free so the shell unit tests drive it directly — the same aggregate-boundary pattern as `protocol-utils.ts`.

### Menu and M3 doc

The 帮助 menu gains 「检查更新…」 (`MenuActions.checkForUpdates`), wired in `src/main/index.ts`. The distribution reference (`docs/deepseek-harness-desktop-m3.md`, previously only a dangling electron-builder comment) now documents the channel, the wiring, and the remaining deferrals.

## Alternatives considered

- **Auto-check on startup with a timer**: rejected for v1 — a manual menu trigger covers the operator path with no background network traffic or update-prompt noise; periodic checks stay deferred.
- **Renderer-driven update UI**: rejected — the shell's other native surfaces (notifications, diagnostics) already keep renderer independence; a message box is consistent and needs no renderer protocol change.

## Consequences

- Packaged builds check for updates on demand and install a downloaded update on quit; every event lands in the shell log, so the diagnostic bundle carries the update trail.
- Dev builds are unaffected: the menu item reports the dev-build notice and electron-updater is never invoked.
- New shell dependency: `electron-updater` (runtime). No core-package changes.
- Deferred: periodic background checks, renderer-side update chrome, and the installer-side crash-dumps path (M3-A; the app now creates `<home>/crashes` itself, so the packaged app needs no installer step for the dumps directory).
