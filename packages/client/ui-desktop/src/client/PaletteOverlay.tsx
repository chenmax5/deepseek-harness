/**
 * Command-palette overlay (Cmd/Ctrl+K): an action list opened by the shell's
 * `command-palette` menu action (or the `dsh-palette-open` page event), plus
 * a session-jump section fed by the sessions store. Selecting an action or a
 * session runs it through the injected face and reports the outcome.
 * @module @deepseek-ai/dsh-client-ui-desktop/PaletteOverlay
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import type { DesktopMenuAction } from '@deepseek-ai/dsh-host-apiproxy/api/desktop'
import type { DesktopActionResult } from './actions.ts'
import type { SessionSwitchRow } from './session-switch.ts'
import { PALETTE_OPEN_EVENT } from './index.ts'

/** The palette's per-session injected face (the slot's `inject` share). */
export interface PaletteOverlayInjected {
  onExecute(action: DesktopMenuAction): Promise<DesktopActionResult>
  /** The session-switch rows for the jump section (synchronous store read). */
  sessions(): readonly SessionSwitchRow[]
}

/** The palette's action rows. */
const ACTIONS: readonly { action: DesktopMenuAction; label: string }[] = [
  { action: { kind: 'new-session' }, label: '新建会话' },
  { action: { kind: 'open-workspace' }, label: '打开工作区…' },
  { action: { kind: 'permission-preset' }, label: '切换权限预设' },
]

/** One filtered palette row: either an action or a session jump. */
type PaletteRow =
  | { readonly kind: 'action'; readonly key: string; readonly label: string; readonly action: DesktopMenuAction }
  | { readonly kind: 'session'; readonly key: string; readonly label: string; readonly sessionId: string }

/**
 * The palette overlay component.
 * @param props - the injected execution face and session rows.
 */
export function PaletteOverlay(props: PaletteOverlayInjected): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [feedback, setFeedback] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const listener = (): void => {
      setQuery('')
      setFeedback(null)
      setOpen(true)
      requestAnimationFrame(() => { inputRef.current?.focus() })
    }
    window.addEventListener(PALETTE_OPEN_EVENT, listener)
    return () => { window.removeEventListener(PALETTE_OPEN_EVENT, listener) }
  }, [])

  const rows = useMemo<readonly PaletteRow[]>(() => {
    const needle = query.trim().toLowerCase()
    const match = (label: string): boolean => label.toLowerCase().includes(needle)
    const actions: PaletteRow[] = ACTIONS
      .filter(row => match(row.label))
      .map(row => ({
        kind: 'action', key: row.label, label: row.label, action: row.action,
      }))
    const sessions: PaletteRow[] = props.sessions()
      .filter(row => match(row.title))
      .map(row => ({
        kind: 'session', key: row.sessionId, label: row.title, sessionId: row.sessionId,
      }))
    return [...actions, ...sessions]
  }, [query, props])

  if (!open) return <></>

  const run = async (row: PaletteRow): Promise<void> => {
    const result = row.kind === 'action'
      ? await props.onExecute(row.action)
      : await props.onExecute({ kind: 'open-session', sessionId: row.sessionId })
    setFeedback(result.message)
    if (result.ok) setTimeout(() => { setOpen(false) }, 600)
  }

  return (
    <div
      role="dialog"
      aria-label="Command palette"
      style={{
        position: 'fixed', inset: 0, zIndex: 1000,
        background: 'rgba(0,0,0,0.35)',
        display: 'flex', alignItems: 'flex-start', justifyContent: 'center',
        paddingTop: '12vh',
      }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) setOpen(false)
      }}
    >
      <div
        role="listbox"
        aria-label="Actions"
        style={{
          width: 'min(560px, 90vw)', background: 'var(--color-surface, #1b1e27)',
          border: '1px solid var(--color-border, #333)', borderRadius: 10,
          boxShadow: '0 12px 40px rgba(0,0,0,0.5)', overflow: 'hidden',
        }}
      >
        <input
          ref={inputRef}
          value={query}
          placeholder="输入命令或会话标题…"
          onChange={(event) => { setQuery(event.target.value) }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setOpen(false)
            if (event.key === 'Enter' && rows[0] !== undefined) void run(rows[0])
          }}
          style={{
            width: '100%', boxSizing: 'border-box', padding: '10px 12px',
            background: 'transparent', border: 'none', outline: 'none',
            color: 'var(--color-text, #eee)', fontSize: 14,
          }}
        />
        <div>
          {rows.map(row => (
            <button
              key={row.key}
              role="option"
              aria-selected="false"
              onClick={() => { void run(row) }}
              style={{
                display: 'block', width: '100%', textAlign: 'left', padding: '8px 12px',
                background: 'transparent', border: 'none', color: 'var(--color-text, #eee)',
                fontSize: 13, cursor: 'pointer',
              }}
            >
              {row.kind === 'session' && '⇥ '}
              {row.label}
            </button>
          ))}
          {rows.length === 0
            ? <div style={{ padding: '8px 12px', color: '#888', fontSize: 13 }}>无匹配命令或会话</div>
            : null}
        </div>
        {feedback !== null
          ? <div style={{ padding: '6px 12px', color: '#888', fontSize: 12 }}>{feedback}</div>
          : null}
      </div>
    </div>
  )
}
