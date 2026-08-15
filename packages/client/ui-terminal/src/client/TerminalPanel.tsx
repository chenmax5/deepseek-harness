// VS Code-style integrated terminal panel: a conversation view tab listing the
// session's terminals with an xterm.js surface for the active one. Output is
// the RAW PTY stream (escape sequences intact, so full-screen programs render)
// pulled through terminal.readRaw; input forwards every keystroke immediately
// through terminal.write; the viewport follows the panel through
// terminal.resize. The owner is the session's live agent, so panel terminals
// close with the session.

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
}

/** Full panel props: the injected face and the `terminal` locale seat. */
export type TerminalPanelProps = TerminalViewInjected & PropsLocale<'terminal'>

/** Raw-output poll cadence (ms). The registry is pull-based; this bounds latency. */
const POLL_MS = 100
/** Monospace cell metrics mirroring TerminalPanel.module.css (13px / 1.15). */
const CELL_WIDTH = 8
const CELL_HEIGHT = 15

/**
 * The terminal panel component.
 * @param props - api face, session id, and the locale seat.
 */
export function TerminalPanel({ api, sessionId, t }: TerminalPanelProps) {
  const [terminals, setTerminals] = useState<readonly TerminalSnapshotWire[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const hostRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const activeRef = useRef<string | null>(null)
  const seenOffsetRef = useRef(0)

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

  /** Fit the xterm viewport to the host element; onResize pushes the PTY the same size. */
  const fit = useCallback((term: Terminal): void => {
    const host = hostRef.current
    if (host === null) return
    const cols = Math.max(2, Math.floor(host.clientWidth / CELL_WIDTH))
    const rows = Math.max(2, Math.floor(host.clientHeight / CELL_HEIGHT))
    if (cols !== term.cols || rows !== term.rows) term.resize(cols, rows)
  }, [])

  // Mount the xterm surface for the active terminal. Every keystroke forwards
  // to the PTY immediately (no line buffering); the onResize handler pushes
  // the PTY the same viewport the fit computed. Fitting is one-shot on mount
  // plus window resizes — a ResizeObserver on the host would re-fire as the
  // terminal's own layout settles and feed a feedback loop.
  useEffect(() => {
    if (activeId === null || hostRef.current === null) return
    activeRef.current = activeId
    seenOffsetRef.current = 0
    const term = new Terminal({ convertEol: true, scrollback: 5000 })
    termRef.current = term
    term.open(hostRef.current)
    term.onData((data) => {
      const id = activeRef.current
      if (id === null) return
      api.write({ sessionId, terminalId: id, text: data })
        .then((response) => {
          if (!response.result.ok) setError(response.result.error.message)
        })
        .catch((cause: unknown) => { setError(cause instanceof Error ? cause.message : String(cause)) })
    })
    term.onResize(({ cols, rows }) => {
      const id = activeRef.current
      if (id === null) return
      api.resize({ sessionId, terminalId: id, rows, cols })
        .then((response) => {
          if (!response.result.ok) setError(response.result.error.message)
        })
        .catch((cause: unknown) => { setError(cause instanceof Error ? cause.message : String(cause)) })
    })
    const raf = requestAnimationFrame(() => { fit(term) })
    const onWindowResize = (): void => { fit(term) }
    window.addEventListener('resize', onWindowResize)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', onWindowResize)
      term.dispose()
      termRef.current = null
      activeRef.current = null
    }
  }, [activeId, api, sessionId, fit])

  // Poll the raw output tail and write deltas into xterm (full emulation).
  useEffect(() => {
    if (activeId === null) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = async (): Promise<void> => {
      if (stopped) return
      try {
        const response = await api.readRaw({
          sessionId, terminalId: activeId, offset: seenOffsetRef.current,
        })
        if (response.result.ok) {
          const { text, next, truncated } = response.result.value
          const term = termRef.current
          if (term !== null && text.length > 0) {
            if (truncated) {
              // The tail pruned bytes the panel never saw: redraw from scratch.
              term.clear()
              term.write('\x1b[2J\x1b[H')
            }
            term.write(text)
          }
          seenOffsetRef.current = next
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
        seenOffsetRef.current = 0
      }
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }, [api, sessionId, activeId, refresh])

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
      </div>
      {activeId === null
        ? <div className={css.empty}>{t('panel.empty')}</div>
        : <div ref={hostRef} className={css.host} />}
      {error !== null && <div className={css.error}>{error}</div>}
    </div>
  )
}
