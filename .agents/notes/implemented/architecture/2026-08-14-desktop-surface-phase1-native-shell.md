# Agent Note: Desktop surface Phase 1 — tray, menu, notifications, deep links, keychain, multi-window

Status: implemented

English | [中文](2026-08-14-desktop-surface-phase1-native-shell.zh.md)

## Problem

The M0 desktop shell (2026-08-13-desktop-surface-m0-electron-shell.md) delivered the window + IPC carrier. Phase 1 adds the native shell: system tray, application menu with accelerators, OS notifications, `dsh://` deep links, keychain-backed credentials, and multi-window.

## Decision

### Host-initiated native actions (the desktop:request channel)

Native actions only the Electron main process can perform — the directory dialog and the OS-encrypted secret store — are served over a new host→main message pair in the desktop IPC protocol (`@deepseek-ai/dsh-host-apiproxy/api/desktop`): `desktop:request` (host) / `desktop:response` (main), dispatched by `runDesktopAction` in the desktop shell against injected `DesktopActions` (dialog/safeStorage), unit-testable. The bridge exposes `ctx.desktopBridge` (`DesktopBridgeRequests`), declared in the protocol leaf so host-side providers in the client group can consume it across the aggregate boundary.

Two new host-side providers replace the OS-command backends the desktop profile mounted in M0: `@deepseek-ai/dsh-client-directory-picker-electron` (native pick capability over the bridge) and `@deepseek-ai/dsh-client-credentials-keychain` (all four credential operations over `keychain:*` actions; the secrets live in a safeStorage-encrypted file under userData — DPAPI/Keychain/libsecret — replacing the plaintext `.env`/file sources of `dsh-credentials-local`). Both resolve the bridge lazily per operation: sibling rows mount concurrently, so a constructor-time `ctx.get` races the connection transport.

### Tray, menu, notifications, deep links, multi-window

- Tray (`src/main/tray.ts`): icon, tooltip, menu (new session / open workspace / restart host / quit). Window close hides to the tray; only the explicit quit path (tray Exit / Cmd+Q) stops the host.
- Application menu (`src/main/menu.ts`): File (new session CmdOrCtrl+N, open workspace CmdOrCtrl+O, new window CmdOrCtrl+Shift+N, restart host, quit), Edit/View/Window roles, and a 会话 group (command palette CmdOrCtrl+K, permission preset CmdOrCtrl+Shift+P). Renderer-facing items broadcast `dsh:menu-action`; main-side items (new window, restart host, quit) are wired directly. CmdOrCtrl+Enter is intentionally not in the menu — the composer already handles it.
- Notifications (`src/main/notifications.ts`): observed directly on the host mux downlink — `approval/requested` and completed `turn/end` frames raise OS notifications; clicking focuses a window. No renderer hop.
- Deep links (`src/main/deep-link.ts`): `dsh://open?workspace=…&session=…` registered via `setAsDefaultProtocolClient`, handled on second-instance argv (Windows/Linux) and `open-url` (macOS). v1 focuses/creates a window; workspace/session application is deferred.
- Multi-window: windows are a `Set`; downlink frames and host-closed broadcast to all; the IPC gateway verifies any live window's sender; each renderer owns its stream subscriptions (the HostProcess already fans out per subscriber).

### The renderer side: ui-desktop

`@deepseek-ai/dsh-client-ui-desktop` (browser plugin, mounted only by the desktop profile) listens for `dsh:menu-action` through the preload bridge (`window.dshDesktop.onMenuAction`) and executes actions via the api client (`new-session` = `sessions.create`, `open-workspace` = `pickDirectory` + `workspace.create`, `permission-preset` = the `/permission` host command through the commands remote). The command palette (Cmd/Ctrl+K) is a minimal overlay registered into `conversation.input.overlay`, opened via a page-level event.

## Alternatives considered

- **OpenPath via Electron**: rejected — `host.openPath` already works through the platform commands the apiproxy defaults use; swapping the implementation would require injecting an opener into `createApiProxy` (core churn) for no functional gain.
- **A host-group picker/keychain package**: rejected — host-side packages cannot import client-group packages across the typecheck aggregates; the providers consume `ctx.desktopBridge` (client group), so they live in the client group like the connection wire layer does.
- **Menu-driven renderer shortcuts**: rejected for Cmd+1..9 session switching — ui-sidebar exposes no activate-session service; documented as deferred (the palette lists create/open/permission only).

## Consequences

- Desktop secrets move from plaintext files to the OS keychain; `.env`/file credential sources are gone by design on the desktop profile.
- The directory picker opens Electron's own dialog (no koffi child process).
- Window close hides to tray; quitting requires the explicit path (with the running-sessions confirmation preserved).
- The desktop profile now mounts three extra rows (electron picker, keychain, ui-desktop).
- Deferred: Cmd+1..9 session switching (needs ui-sidebar to expose activation), palette session jumping, deep-link workspace/session application, tray busy-state tooltip wiring, macOS `open-url` packaging registration (installer-owned).
