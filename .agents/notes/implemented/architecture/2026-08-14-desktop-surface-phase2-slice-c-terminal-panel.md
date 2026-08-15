# Agent Note: Desktop surface Phase 2, slice C — integrated terminal panel (ui-terminal)

Status: implemented

English | [中文](2026-08-14-desktop-surface-phase2-slice-c-terminal-panel.zh.md)

## Problem

The M2 breakdown scoped P2-C to an in-session terminal panel: an xterm.js surface in the conversation view that spawns a shell, renders output, and forwards input. The repo already had the pieces on the host side — an owner-scoped persistent-PTY registry (`packages/terminal/terminal`, `TerminalSessionService`, spawn/read/send/signal/kill/list with exact-Agent ownership) and a bash backend (`terminal-bash` on node-pty, already in `subprocess-local`) — but nothing UI-facing: there was no `terminal.*` api domain, no client panel, and the registry's owner contract is exact-Agent, so a panel needed a way to own PTY sessions without a model tool call.

## Decision

### Reuse the owner-scoped PTY registry; the panel's terminals are owned by the session's live agent

The new `terminal.*` api domain (six unary methods on the `ApiProxy`: `open`/`read`/`send`/`signal`/`close`/`list`) resolves the session's live agent through the agents registry and calls `TerminalSessionService` with it as owner — so panel PTYs ride session teardown exactly like model terminals, with zero changes to the registry contract. The model-facing terminal tools are deliberately NOT mounted in the base bundle (the bundle comments document the row-id reasoning), so panel sessions stay UI-owned in practice.

### A protocol-level wire domain with pull-based read and settle-waiting send

Wire shapes live in `api/terminal.ts` + `terminal.schema.ts` (rpc-map, fetch carrier, fixture lane all wired). Terminal ids are plain wire strings; the registry's branded id is minted host-side. `read` returns one bounded scrollback page (`{text, totalLines, lineBegin, lineEnd, truncated}`) — the registry is pull-based, so the panel polls instead of receiving pushed deltas. `send` waits on the operation's settle (prompt / silence / timeout / exit) and returns the remaining viewport, the same vocabulary the model tools use, so a panel terminal behaves like a model terminal. The api proxy reaches the registry through the optional `terminals` service (`ctx.get('terminals')` — same optional-service pattern as `approval`/`fsPatch`), answering `terminal-unavailable` when a profile mounts none and `session-not-found` when no live agent exists.

### New client package `packages/client/ui-terminal`

One `conversation.view` tab (id `terminal`, order 20) that lists the session's terminals and renders the active one through xterm.js: a 300ms read poll (page 500) paints output, input lines buffer locally and submit through `terminal.send` on Enter, tabs open/close terminals (`terminal.open`/`terminal.close`). The panel drives a structural `TerminalApiFace` declared in-package, so the client bundle keeps no value edge to the connection package — the wiring casts at the single injection point (`ctx.get('connection')`), the same discipline ui-tool's review face uses. Locale namespace `terminal` (zh/en).

### Bundle wiring and the webserver-free module registry

Base bundle mounts `terminal-sessions` (`@deepseek-ai/dsh-terminal`) + `terminal-shell` (`@deepseek-ai/dsh-terminal-bash`); the desktop bundle mounts `ui-terminal`; the browser profile mounts neither (browser sessions have no live agent to own a PTY). Wiring the desktop profile exposed that `ClientModuleRegistry` still required `webServer` (bundle route + index tap); it now mounts those only when a webserver exists (`ctx.inject(['webServer'], …)`) — the desktop profile has no webserver, and its shell reads the boot graph and bundles through the desktop transport.

## Alternatives considered

- **New UI-terminal host service with its own owner kind**: rejected — the registry's exact-Agent owner contract already provides lifecycle; the live-agent owner was sufficient and kept the registry untouched.
- **Push-based terminal output over a new downlink stream**: rejected for v1 — the registry is pull-based; the poll matches the model tools' read semantics and keeps the wire small.
- **Mounting the model-facing terminal tools in the base bundle**: rejected — panel sessions must stay UI-owned, and the tools need no model access.

## Consequences

- Desktop sessions get an in-session terminal tab; `terminal.*` is a protocol-level domain (rpc-map, schemas, fetch carrier, fixture lane) with two wire error codes (`terminal-unavailable`, `session-not-found`), browser-safe.
- New client package `ui-terminal` with panel tests; desktop E2E smoke covers open → MOTD render → typed echo.
- The E2E suite exposed and fixed a client-aggregate type breakage: the electron carrier test imported the apiproxy ROOT for `RpcId`, dragging the host-side `sessions: SessionStore` Context augmentation into the client program (which broke the runtime's `ISessions` face in unrelated tests); the import moved to the connection client face. Both IApiClient test fakes gained the `terminal` domain and `host.applyPatch`.
- On Windows the panel shell is `powershell.exe` (the base bundle's `terminal-shell` row branches on `process.platform`; bash is absent there) and `subprocess-local` degrades process inspection to none — sends settle on prompt text / silence / timeout, foreground-group `signal` is unsupported (keyboard Ctrl+C still works through the PTY), and teardown kills the shell through node-pty's no-signal kill (named signals are unsupported on Windows). The PowerShell prompt function emits the same OSC 133;D marker + `dsh> ` so startup and send settles stay prompt-accurate.
- The panel toolbar offers 「系统终端」 — the privileged `host.openTerminal(sessionId)` opens the OS's own visible terminal at the session project cwd (Windows Terminal with a visible PowerShell fallback, Terminal.app on macOS, x-terminal-emulator on desktop Linux), the escape hatch for everything the line-oriented panel cannot do; the session id resolves host-side so no path crosses the wire.
- Deferred: full-screen interactive programs (vim, top) render degraded because the registry is line-oriented; input waits on the send's settle for long-running foreground commands (backend timeout applies).
