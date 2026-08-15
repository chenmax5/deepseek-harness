# `@deepseek-ai/dsh-client-ui-desktop`

English | [中文](README.zh.md)

Desktop shell integration plugin (browser half): listens for the native menu/tray/deep-link actions the shell broadcasts (`window.dshDesktop.onMenuAction` — new session, open workspace, permission preset, session switching via Cmd/Ctrl+1..9) and runs them through the api client and the sessions/workspaces services, and renders the command palette (Cmd/Ctrl+K) as an overlay in the conversation input — action list plus a session-jump section fed by the sessions store. Deep links (`dsh://open?workspace=…&session=…`) arrive as `deep-link-open` actions that register the workspace and open the session (waiting for the cold-boot list when needed). Mounted only by the desktop profile ([`dsh-desktop-app`](../../bundle/desktop/README.md)).

## Model Experience

None, as this browser-side UI plugin layer registers no prompt, tool schema, or result of its own — the actions it triggers (new session, open workspace, permission preset, session switching, deep-link application) route through the connection's api client and the sessions/workspaces services, whose host packages own every model-visible effect.

#### KV Cache effect

None directly; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

- **The palette is a minimal list** — no fuzzy ranking beyond substring filtering, and no keyboard navigation beyond Enter/Escape.
- **Native accelerators are not e2e-covered** — Cmd/Ctrl+1..9 are Electron menu accelerators, unreachable from synthetic input; the session-jump path they share with the palette is covered by the smoke test.
