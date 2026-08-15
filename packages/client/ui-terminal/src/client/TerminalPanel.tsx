// Persistent-PTY terminal panel: a conversation view tab listing the session's
// terminals with an xterm.js surface for the active one. Output rides a read
// poll (the terminal registry is pull-based; the model tools read the same
// scrollback), input goes through terminal.send which waits on the operation's
// settle (prompt / silence / timeout) like the model tools. The owner is the
// session's live agent, so panel terminals close with the session.

import { useCallback, useEffect, useRef, useState } from 'react'
import { Terminal } from 'xterm'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import type { TerminalApiFace, TerminalSnapshotWire } from './terminal-face.ts'
import css from './TerminalPanel.module.css'

/** The panel's injected face: the terminal api plus the session identity. */
export interface TerminalViewInjected {
  api: TerminalApiFace
  sessionId: SessionId
  /** Open a visible native terminal at the session's project cwd (host.openTerminal). */
  openSystemTerminal(): Promise<void>
}

/** Full panel props: the injected face and the `terminal` locale seat. */
export type TerminalPanelProps = TerminalViewInjected & PropsLocale<'terminal'>

/** Output poll cadence (ms). The registry is pull-based; this bounds latency. */
const POLL_MS = 300
/** Scrollback page size per poll (the registry caps anyway). */
const POLL_COUNT = 500

/**
 * The terminal panel component.
 * @param props - api face, session id, and the locale seat.
 */
export function TerminalPanel({ api, sessionId, t, openSystemTerminal }: TerminalPanelProps) {
  const [terminals, setTerminals] = useState<readonly TerminalSnapshotWire[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const hostRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const lineRef = useRef('')
  const seenRef = useRef(0)

  const refresh = useCallback(async (): Promise<void> => {
    const response = await api.list({ sessionId })
    if (!response.result.ok) return
    setTerminals(response.result.value.items)
  }, [api, sessionId])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const openTerminal = useCallback(async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const response = await api.open({
        sessionId,
        type: 'shell',
        name: `ui-${terminals.length + 1}`,
      })
      if (!response.result.ok) {
        setError(response.result.error.message)
        return
      }
      setActiveId(response.result.value.sessionId)
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }, [api, sessionId, terminals.length, refresh])

  // Mount the xterm surface for the active terminal; input lines buffer and
  // submit on Enter through terminal.send.
  useEffect(() => {
    if (activeId === null || hostRef.current === null) return
    const term = new Terminal({ convertEol: true })
    termRef.current = term
    seenRef.current = 0
    term.open(hostRef.current)
    term.onData((data) => {
      if (data === '\r') {
        const line = lineRef.current
        lineRef.current = ''
        void api.send({ sessionId, terminalId: activeId, text: line, submit: true })
          .then((response) => {
            if (!response.result.ok) setError(response.result.error.message)
          })
          .catch((cause: unknown) => { setError(cause instanceof Error ? cause.message : String(cause)) })
      } else if (data === '\x7f') {
        lineRef.current = lineRef.current.slice(0, -1)
      } else if (data >= ' ' || data === '\t') {
        lineRef.current += data
      }
    })
    return () => {
      term.dispose()
      termRef.current = null
    }
  }, [activeId, api, sessionId])

  // Poll the active terminal's scrollback and append unseen output.
  useEffect(() => {
    if (activeId === null) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = async (): Promise<void> => {
      // The first-line guard stops post-unmount ticks (the cleanup flips
      // `stopped` before clearing the timer); later checks are deliberately
      // absent — after the await the component may be gone, and the guard
      // above is the only one oxlint can prove.
      if (stopped) return
      try {
        const response = await api.read({ sessionId, terminalId: activeId, offset: 0, count: POLL_COUNT })
        if (response.result.ok) {
          const { text } = response.result.value
          const term = termRef.current
          if (term !== null && text.length > 0) {
            if (text.length >= seenRef.current) {
              const delta = text.slice(seenRef.current)
              if (delta.length > 0) term.write(delta)
            } else {
              // The scrollback rotated (truncated from the front): redraw.
              term.write('\x1b[2J\x1b[H')
              term.write(text)
            }
          }
          seenRef.current = text.length
        }
      } catch (cause: unknown) {
        setError(cause instanceof Error ? cause.message : String(cause))
      }
      timer = setTimeout(() => { void tick() }, POLL_MS)
    }
    void tick()
    return () => {
      stopped = true
      if (timer !== undefined) clearTimeout(timer)
    }
  }, [activeId, api, sessionId])

  const closeTerminal = useCallback(async (terminalId: string): Promise<void> => {
    setError(null)
    try {
      const response = await api.close({ sessionId, terminalId })
      if (!response.result.ok) {
        setError(response.result.error.message)
        return
      }
      if (activeId === terminalId) {
        setActiveId(null)
        seenRef.current = 0
      }
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }, [api, sessionId, activeId, refresh])

  // Open the OS's own terminal at the session project directory — the escape
  // hatch for everything the line-oriented in-app panel cannot do (full-screen
  // programs, signals, real history).
  const openInSystemTerminal = useCallback(async (): Promise<void> => {
    setError(null)
    try {
      await openSystemTerminal()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }, [openSystemTerminal])

  return (
    <div className={css.panel}>
      <div className={css.toolbar}>
        <div className={css.tabs}>
          {terminals.map(terminal => (
            <span key={terminal.sessionId} className={`${css.tab} ${terminal.sessionId === activeId ? css.tabActive : ''}`}>
              <button
                type="button"
                className={css.tab}
                onClick={() => { setActiveId(terminal.sessionId) }}
              >
                {terminal.name ?? terminal.type}
              </button>
              <button
                type="button"
                className={css.tabClose}
                aria-label={t('panel.close')}
                onClick={() => { void closeTerminal(terminal.sessionId) }}
              >
                ×
              </button>
            </span>
          ))}
        </div>
        <button
          type="button"
          className={css.openButton}
          disabled={busy}
          onClick={() => { void openTerminal() }}
        >
          {t('panel.open')}
        </button>
        <button
          type="button"
          className={css.systemButton}
          onClick={() => { void openInSystemTerminal() }}
        >
          {t('panel.system')}
        </button>
      </div>
      {activeId === null
        ? <div className={css.empty}>{t('panel.empty')}</div>
        : <div ref={hostRef} className={css.host} />}
      {error !== null && <div className={css.error}>{error}</div>}
    </div>
  )
}
