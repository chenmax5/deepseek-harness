# Agent Note: Desktop surface M0 — the Electron shell, the custom page protocol, and the IPC carrier

Status: implemented

English | [中文](2026-08-13-desktop-surface-m0-electron-shell.zh.md)

## Problem

`dsh web` serves the GUI over HTTP; a desktop surface needs the same GUI in a native window with no listening port and no browser dependency. The [GUI layering note](2026-07-19-gui-layering-and-rpc-protocol.md) reserved the seat: an Electron shell would reuse the web client packages over an IPC fetch carrier ("would swap only doFetch; contract and base class unchanged"). M0 delivers that shell: `@deepseek-ai/dsh-desktop` (Electron main + preload), the `desktop` profile (`@deepseek-ai/dsh-desktop-app` bundle), the desktop transport inside `@deepseek-ai/dsh-client-connection` (host bridge + `ElectronApiClient`), and a `dsh-app://` page protocol that serves the built frontend and the `/plugins/*` bundles without a webserver.

## Decision

### Process model: the harness runs as an independent Node child

The Electron main process is system-surface only (window, single instance, window state, exit confirmation, protocol, IPC gateway). It spawns `dsh --profile desktop` as a `child_process` child with stdio `ipc` and a hidden console on Windows (`windowsHide`, so the packaged GUI never shows a node terminal window), overridable binary via `DSH_HOST_NODE` (default `node`). Rationale: crash isolation with automatic restart (the renderer reconnects through the existing `ConnectionController` backoff), and a Node version independent of Electron's bundled runtime (the harness engines require `^22.19 || >=24`; the machine's system Node is the dev host, packaging will ship a bundled runtime). The host is the existing profile boot: desktop = base + web-app + desktop-app bundle layers, so nothing harness-shaped is reimplemented.

### Transport: the desktop carrier inside dsh-client-connection

`transport: desktop` on the connection row selects the desktop transport; `http` remains the default. The host half ([`src/desktop-bridge.ts`](../../../../packages/client/connection/src/desktop-bridge.ts)) composes the same gateway the HTTP path uses — `toFetchHandler(apiProxy)` plus the privileged-method fence semantics — over a `DesktopChannel` abstraction (the real one rides `child_process` IPC; tests inject an in-memory fake). It pumps the mux/host streams to `frame` messages and answers `boot`/`bundle` pulls from `ctx.clientModules` (`graph()` / `clientPath()`). The browser half ([`src/client/electron-api-client.ts`](../../../../packages/client/connection/src/client/electron-api-client.ts)) subclasses `AbstractApiClient`, swapping only `doFetch` (through the preload bridge `window.dshDesktop`) and the `openMux`/`openHost` stream subscriptions; the generic RPC channels (`createWebConnectionRpc`) gain an injectable transport for the same reason. Protocol invariants, zod validation, and rpcId discipline are untouched — the reserved seat, fulfilled.

The message vocabulary is a new shared leaf `@deepseek-ai/dsh-host-apiproxy/api/desktop` (browser-safe types for main↔host messages plus the `DesktopRendererBridge` preload face), reachable from both the host app and the client package across the aggregate boundary.

### Page protocol: `dsh-app://`, not `file://`

The earlier layering note expected Electron to load built files over `file://` with the fetch carrier on IPC. `file://` gives an opaque origin and breaks absolute asset paths and script loading; a privileged custom scheme (`dsh-app://`, registered `standard` + `secure` + `supportFetchAPI` + `corsEnabled`) gives a real origin (localStorage, CSP-able), serves the vite dist unchanged (default base), injects `__DSH_BOOT__` (mirror of the web carrier's index tap — the injection helper is duplicated at the host/client aggregate boundary and pinned by protocol tests), and serves `/plugins/<id>/client.js` (+ `.map`) from the host over IPC. The renderer's API traffic never reaches the protocol — `ElectronApiClient` routes every `ClientRequest` over the IPC bridge. This satisfies the note's intent (no HTTP server, no port) with a strictly better origin model.

### Webserver became optional where the desktop profile needs the service without HTTP

Two packages previously required `webServer` statically even though the desktop profile needs their services (not their routes): `dsh-client-connection` (the browser plugin scan needs the entry mounted; routes mount only when a webserver exists) and `dsh-client-modules` (the desktop shell needs `graph()`/`clientPath()`, not the bundle route). Both switch to runtime `ctx.inject(['webServer'], ...)` so the web profile behavior is byte-identical while the desktop profile mounts them HTTP-free.

## Alternatives considered

- **Run the host inside the Electron main process or a `utilityProcess`**: rejected — both are coupled to Electron's bundled Node (engines conflict), and the main process would lose crash isolation; the child-process model reuses the exact `dsh --profile` boot path.
- **`file://` + relative-base build + loader fetch override**: rejected — opaque origin, asset-path fragility, and a module-loader seam to touch; the custom protocol keeps the built dist unchanged.
- **Loopback HTTP (Electron as a browser wrapper)**: rejected — opens a listening port and leaves the renderer on a real HTTP origin, against the no-port privacy intent.
- **A separate `dsh-host-desktop-bridge` package**: rejected — no host-side TS package may import client-group packages (the dual-aggregate boundary), and the desktop transport is connection's business; the bridge is the connection package's `/desktop`-style face inside the same package instead.

## Consequences

- The desktop surface reuses the entire web client tree; M0 acceptance is "the same GUI, no port": the Playwright Electron smoke boots the real app + real host in fixture mode and waits for the settled three-column frame.
- `transport` is deployment configuration: a desktop deployment stays `http`-composable if it ever mounts a webserver, and the web surface is untouched.
- Accepted costs: the boot-graph injection helper is duplicated (aggregate boundary), the `dsh-app://` protocol handler is Electron-specific, and the desktop e2e lane launches a GUI (Windows-exercised today).
- Deferred: tray/menus/deep links/notifications/keychain (Phase 1), editor/diff/terminal/codebase (Phase 2), packaging/updates (Phase 3); the `app:desktop-surface` orientation section; a shared-leaf home for the boot-graph injection.
