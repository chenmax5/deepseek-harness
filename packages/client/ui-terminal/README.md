# `@deepseek-ai/dsh-client-ui-terminal`

English | [中文](README.zh.md)

Persistent-PTY terminal panel (xterm.js) as a conversation view tab: lists the session's terminals, opens new ones, renders the active terminal's scrollback through a read poll, and forwards typed input through `terminal.send` (which waits on the operation's settle — prompt / silence / timeout — like the model-facing terminal tools). The toolbar's 「系统终端」 button opens the OS's own visible terminal at the session project cwd through the privileged `host.openTerminal` — the escape hatch for everything the line-oriented panel cannot do (full-screen programs, signals, real history). The owner is the session's live agent, so panel terminals close with the session; the model-facing terminal tools are not mounted by default, so the panel's terminals stay UI-owned. Mounted by the desktop profile ([`dsh-desktop-app`](../../bundle/desktop/README.md)).

## Model Experience

None, as this browser-side UI plugin registers no prompt, tool schema, or result of its own — it drives the `terminal.*` api domain, whose host service owns the PTY lifecycle.

#### KV Cache effect

None directly; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

- **Input waits on the send's settle** — a long-running foreground command holds the panel's input until the backend timeout (default 30s) or the shell returns to a prompt; the read poll keeps rendering output meanwhile.
- **Pull-based output** — the panel polls the terminal scrollback (300ms cadence) instead of receiving pushed deltas.
- **Full-screen interactive programs** (vim, top) render degraded output because the registry is line-oriented.
