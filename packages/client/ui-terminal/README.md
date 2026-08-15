# `@deepseek-ai/dsh-client-ui-terminal`

English | [中文](README.zh.md)

VS Code-style integrated terminal panel (xterm.js) as a conversation view tab: lists the session's terminals, opens new ones, and renders the active one from the RAW PTY stream pulled through `terminal.readRaw` — escape sequences intact, so full-screen programs (vim, top) render natively. Every keystroke forwards immediately through `terminal.write` (no line buffering, no settle wait), and the viewport follows the panel through `terminal.resize`. The owner is the session's live agent, so panel terminals close with the session; the model-facing terminal tools are not mounted by default, so the panel's terminals stay UI-owned. Mounted by the desktop profile ([`dsh-desktop-app`](../../bundle/desktop/README.md)).

## Model Experience

None, as this browser-side UI plugin registers no prompt, tool schema, or result of its own — it drives the `terminal.*` api domain, whose host service owns the PTY lifecycle.

#### KV Cache effect

None directly; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

- **Pull-based output** — the panel polls the raw tail (100ms cadence) instead of receiving pushed deltas; latency is bounded by the poll.
- **Line-oriented host scrollback for model tools** — the model-facing `terminal.read`/`terminal.send` path stays sanitized and settle-based; the panel's raw path is the interactive surface.
