# Agent Note: Desktop packaging — pin @electron/get 3.1.0 for the NSIS toolset

Status: implemented

English | [中文](2026-08-15-desktop-packaging-electron-get-override.zh.md)

## Problem

`pnpm --filter @deepseek-ai/dsh-desktop run package:win` crashed after packaging the app, during the NSIS toolset download: `TypeError: Cannot read properties of undefined (reading 'ReadWrite')` in app-builder-lib's `resolveCacheMode`. app-builder-lib 26.15.3 reads `ElectronDownloadCacheMode` from `@electron/get`, an export that exists only from @electron/get 3.1.0, but its own declared range `^3.0.0` resolved 3.0.0, which lacks it. The unpacked build (`electron-builder --dir`) never touches that path, which is why the app itself packaged while the installer step failed.

## Decision

`pnpm-workspace.yaml` overrides `'@electron/get@3.0.0': '3.1.0'`: the resolved 3.0.0 instance is pinned to 3.1.0, which stays inside app-builder-lib's declared `^3.0.0` range and adds the missing export. The selector matches exactly 3.0.0, so instances resolving newer majors are untouched. A workspace comment records the reason, including the condition for removing the override (app-builder-lib dropping `^3.0.0`).

## Alternatives considered

- **`pnpm update @electron/get`** — rejected: it re-resolved unrelated ranges (hono, jose, express-rate-limit, eventsource, and others) into the lockfile while still keeping 3.0.0, so the churn bought nothing.
- **Upgrading electron-builder/app-builder-lib** — rejected: electron-builder 26.15.3 pins app-builder-lib 26.15.3 exactly, and app-builder-lib 26.15.4 through 26.15.7 still declare `^3.0.0`, so no available patch fixes the mismatch.
- **Patching app-builder-lib locally** — rejected: a `patchedDependencies` diff against a compiled file is heavier than a one-line override and would need maintenance across upgrades.

## Consequences

- The NSIS installer builds on Windows: `package:win` produces the setup exe, its blockmap, and `latest.yml` for the GitHub Releases update channel.
- The lockfile change is minimal — the 3.0.0 → 3.1.0 resolution entries only.
- The override is inert once app-builder-lib's range stops resolving 3.0.0; the workspace comment names that removal condition.
