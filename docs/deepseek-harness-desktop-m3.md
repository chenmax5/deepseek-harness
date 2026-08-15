# Desktop distribution and updates (Phase 3)

English | [中文](deepseek-harness-desktop-m3.zh.md)

The desktop application ([`@deepseek-ai/dsh-desktop`](../apps/desktop/README.md)) ships installers and updates through `electron-builder` ([electron-builder.yml](../apps/desktop/electron-builder.yml)). Phase 3 covers packaging, the auto-update channel, and the stability base the notes below document. Packaging targets are configured for Windows (NSIS), macOS (DMG), and Linux (AppImage + deb).

## Packaging model

The harness host runs as an independent Node process ([DR-2](../.agents/notes/implemented/architecture/2026-08-13-desktop-surface-m0-electron-shell.md)), never on Electron's bundled Node. The packaged app therefore ships the `@deepseek-ai/dsh` CLI and its full dependency closure as real files inside the install directory (`asar: false`), and native modules such as `node-pty` are built for the host Node ABI (`npmRebuild: false`). A bundled host runtime can later replace the system `node` through the `DSH_HOST_NODE` override.

The Windows NSIS target is a per-user, directory-choice installer (`oneClick: false`, `perMachine: false`); the macOS target is a standard DMG with hardened runtime and entitlements for signing and notarization; the Linux targets are an AppImage and a deb. The icon set under `apps/desktop/build/` (ico/icns/png plus the entitlements plist) is a generated placeholder mark; replace it with final brand art before the first signed release.

## Auto-update channel

The `publish` section points at GitHub Releases (`electron-updater` semantics). The main process wires `electron-updater` ([updater.ts](../apps/desktop/src/main/updater.ts)): the 帮助 → 检查更新… menu item triggers a manual check, a downloaded update installs on quit, and every event is logged to the shell log. The updater is inert outside packaged builds (dev reports a notice instead). Deferred: periodic background checks, and the installer-side crash-dumps path ([M3-A](../.agents/notes/implemented/architecture/2026-08-14-desktop-surface-phase3-slice-b-stability-base.md)).

## Stability base

Crash handling and the diagnostic bundle are implemented ([stability base](../.agents/notes/implemented/architecture/2026-08-14-desktop-surface-phase3-slice-b-stability-base.md)): crash dumps land under `<home>/crashes` (the directory is created by the app at startup, so the packaged app needs no installer step), host stderr is tee'd to a bounded shell log under `<home>/logs`, and the 文件 → 导出诊断包 menu item collects a shareable zip whose credentials reduce to a presence summary.

## Requirements by platform

- **Windows**: `pnpm --filter @deepseek-ai/dsh-desktop run package:win` produces the NSIS installer; smoke-tested on Windows today.
- **macOS**: signing and notarization require `CSC_LINK`/`CSC_KEY_PASSWORD` and the notarization CI platform.
- **Linux**: the AppImage and deb require their Linux CI platform for installer smoke.
