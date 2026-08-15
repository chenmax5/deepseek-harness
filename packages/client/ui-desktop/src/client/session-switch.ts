/**
 * Cmd/Ctrl+1..9 session-switch derivation: the ordered, non-blank session
 * rows the desktop shell's `activate-session` action targets. Pure over a
 * structural list-store projection so the mapping is unit-testable without
 * the client runtime; the wiring layer feeds it `ctx.sessions.list`'s
 * snapshot verbatim.
 * @module @deepseek-ai/dsh-client-ui-desktop/session-switch
 */

import type { SessionId } from '@deepseek-ai/dsh-session/types'

/** The Cmd/Ctrl+1..9 ceiling — one accelerator per row. */
export const SESSION_SWITCH_LIMIT = 9

/** One switching row. */
export interface SessionSwitchRow {
  readonly sessionId: SessionId
  /** The list row's display title (durable title, project basename, then id). */
  readonly title: string
  /** Epoch-ms last-update instant, for palette relative-time display. */
  readonly updatedAt: number
  /** True for the currently selected session. */
  readonly current: boolean
}

/** The list-store projection this derivation consumes (structural, dependency-free). */
export interface SessionListLike {
  readonly ids: readonly SessionId[]
  readonly byId: Readonly<Record<string, {
    readonly displayTitle: string
    readonly blank: boolean
    readonly updatedAt: number
  }>>
  readonly current: SessionId | undefined
}

/**
 * Derive the switching rows: host list order, blank New-Session placeholders
 * excluded (they are not real sessions to switch to), capped at
 * {@link SESSION_SWITCH_LIMIT}. The current row rides along so surfaces can
 * mark it (palette) or skip it (a no-op switch stays a no-op).
 * @param list - the sessions list-store snapshot.
 * @param limit - row cap; defaults to the accelerator ceiling.
 * @returns the ordered rows.
 */
export function sessionSwitchRows(list: SessionListLike, limit: number = SESSION_SWITCH_LIMIT): SessionSwitchRow[] {
  const rows: SessionSwitchRow[] = []
  for (const id of list.ids) {
    if (rows.length >= limit) break
    const row = list.byId[id as string]
    if (row === undefined || row.blank) continue
    rows.push({
      sessionId: id,
      title: row.displayTitle,
      updatedAt: row.updatedAt,
      current: id === list.current,
    })
  }
  return rows
}
