/**
 * Cmd/Ctrl+1..9 session-switch derivation: host order, blanks excluded,
 * capped at the accelerator ceiling, current row marked.
 */

import { describe, expect, it } from 'vitest'
import { SessionId } from '@deepseek-ai/dsh-session'
import { SESSION_SWITCH_LIMIT, sessionSwitchRows, type SessionListLike } from '../src/client/session-switch.ts'

function list(overrides: Partial<SessionListLike> = {}): SessionListLike {
  return {
    ids: [],
    byId: {},
    current: undefined,
    ...overrides,
  }
}

describe('sessionSwitchRows', () => {
  it('returns rows in host order with titles and the current mark', () => {
    const rows = sessionSwitchRows(list({
      ids: [SessionId('s-1'), SessionId('s-2')],
      byId: {
        's-1': { displayTitle: 'One', blank: false, updatedAt: 10 },
        's-2': { displayTitle: 'Two', blank: false, updatedAt: 20 },
      },
      current: SessionId('s-2'),
    }))
    expect(rows).toEqual([
      { sessionId: SessionId('s-1'), title: 'One', updatedAt: 10, current: false },
      { sessionId: SessionId('s-2'), title: 'Two', updatedAt: 20, current: true },
    ])
  })

  it('excludes blank New-Session placeholders', () => {
    const rows = sessionSwitchRows(list({
      ids: [SessionId('s-1'), SessionId('s-2')],
      byId: {
        's-1': { displayTitle: 'One', blank: true, updatedAt: 10 },
        's-2': { displayTitle: 'Two', blank: false, updatedAt: 20 },
      },
    }))
    expect(rows.map(row => row.sessionId)).toEqual([SessionId('s-2')])
  })

  it('skips rows absent from the byId index', () => {
    const rows = sessionSwitchRows(list({
      ids: [SessionId('s-1'), SessionId('s-2')],
      byId: {
        's-1': { displayTitle: 'One', blank: false, updatedAt: 10 },
      },
    }))
    expect(rows.map(row => row.sessionId)).toEqual([SessionId('s-1')])
  })

  it('caps at the accelerator ceiling', () => {
    const ids = Array.from({ length: SESSION_SWITCH_LIMIT + 5 }, (_, i) => SessionId(`s-${i}`))
    const byId: Record<string, { displayTitle: string; blank: boolean; updatedAt: number }> = {}
    for (const id of ids) byId[id as string] = { displayTitle: id, blank: false, updatedAt: 0 }
    const rows = sessionSwitchRows(list({ ids, byId }))
    expect(rows).toHaveLength(SESSION_SWITCH_LIMIT)
  })

  it('honors an explicit lower limit', () => {
    const rows = sessionSwitchRows(list({
      ids: [SessionId('s-1'), SessionId('s-2'), SessionId('s-3')],
      byId: {
        's-1': { displayTitle: 'One', blank: false, updatedAt: 0 },
        's-2': { displayTitle: 'Two', blank: false, updatedAt: 0 },
        's-3': { displayTitle: 'Three', blank: false, updatedAt: 0 },
      },
    }), 2)
    expect(rows).toHaveLength(2)
  })
})
