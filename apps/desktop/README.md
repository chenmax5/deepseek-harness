# `@deepseek-ai/dsh-desktop`

English | [中文](README.zh.md)

The Electron desktop application for DeepSeek Harness. It presents the same GUI as `dsh web` (the full browser plugin roster) inside a native window, with no HTTP server and no listening port: the main process owns the window, the `dsh-app://` page protocol, and the IPC gateway, and spawns the harness as an independent host process (`dsh --profile desktop`, the [`dsh-desktop-app`](../packages/bundle/desktop/README.md) bundle) that carries the four-quadrant RPC over `child_process` IPC ([`dsh-client-connection`](../../packages/client/connection/README.md), transport: `desktop`).

## Process model

- **Main process** (`src/main/`): window lifecycle, single-instance lock, window-state persistence, exit confirmation (running sessions gate), the `dsh-app://` protocol (serves the built frontend and the `/plugins/*` bundles, injects `__DSH_BOOT__`), and the IPC gateway (sender-verified).
- **Host process** (`dsh --profile desktop`, spawned by `src/main/host-process.ts`): the whole harness — sessions, agents, tools, approvals, persistence. It is an independent Node process (`DSH_HOST_NODE` overrides the binary; default `node`), restarted with backoff on exit; the renderer reconnects (reconnect = rebuild) without a reload.
- **Renderer** (the built [`dsh-web-frontend`](../web/README.md) dist): the client plugin tree, its connection carrier swapped for `ElectronApiClient` when the preload bridge (`window.dshDesktop`) is present.

## Running

```sh
pnpm run build          # builds libs, the web dist, and this app
pnpm --filter @deepseek-ai/dsh-desktop run dev   # tsc + tsdown + electron .
pnpm run test:desktop   # build + Playwright Electron smoke (keyless fixture mode)
```

`DSH_DESKTOP_FIXTURE=1` boots the page in keyless fixture mode (`?fixture=1`), useful for development and the e2e lane. The host child is spawned with the system Node in dev and in the packaged app; `DSH_HOST_NODE` overrides the binary, and a bundled host runtime is future work (see [docs/deepseek-harness-desktop-m3.md](../docs/deepseek-harness-desktop-m3.md)).

## Native shell

The main process owns the system surfaces: a tray (new session / open workspace / restart host / quit), an application menu with accelerators (Cmd/Ctrl+N/O/Shift+N, Cmd/Ctrl+K/Shift+P, Cmd/Ctrl+1..9 session switching, 导出诊断包, 检查更新), OS notifications for approvals and completed turns, `dsh://open` deep links, and a multi-window model where closing a window hides to the tray and only the explicit quit path stops the host. Desktop secrets live in the OS keychain (safeStorage-encrypted under userData) through `@deepseek-ai/dsh-client-credentials-keychain`; the directory picker uses Electron's native dialog through `@deepseek-ai/dsh-client-directory-picker-electron`. Auto-updates run through `electron-updater` against the GitHub Releases channel (dev builds report a notice instead).

## Model Experience

No model-visible behavior beyond the web surface it reuses: this app adds no prompt section or tool. The [desktop surface orientation](../docs/architecture.md#desktop-surface) lives in the architecture map.

## Known Limitations and Deferred Work

- **Requires built artifacts** — the frontend dist (`build:web`) and the CLI libs (`build:lib`) must exist before launch; resolution fails loud otherwise.
- **Packaging (Phase 3)** — `electron-builder` targets are configured (NSIS/DMG/AppImage+deb) with the GitHub Releases auto-update channel wired; the `build/` icons are a generated placeholder mark until the first signed release, and macOS signing/notarization plus Linux installer smoke need their CI platforms (see [docs/deepseek-harness-desktop-m3.md](../docs/deepseek-harness-desktop-m3.md)).
- **Windows-first** — the e2e lane launches a GUI and is exercised on Windows today.
