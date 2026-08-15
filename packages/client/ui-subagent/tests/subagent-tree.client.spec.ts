/**
 * Subagent-tree derivation: catalog + session-store projection into the
 * pre-order row list — branch expansion, diagnostics, and lineage running
 * counts.
 */

import { describe, expect, it } from 'vitest'
import type { SessionId, SubagentCatalogSnapshot, SessionSummary } from '@deepseek-ai/dsh-client-runtime/client'
import { deriveSubagentForest } from '../src/client/subagent-tree.ts'

const sid = (id: string): SessionId => id as SessionId

const CHILD_A: SubagentCatalogSnapshot['entries'][number] = {
  kind: 'child', id: sid('a'), activity: 'running', hasChildren: true, mode: 'continuable', label: 'worker A',
}
const CHILD_B: SubagentCatalogSnapshot['entries'][number] = {
  kind: 'child', id: sid('b'), activity: 'inactive', hasChildren: false, mode: 'one-shot', label: 'task B',
}
const DIAGNOSTIC: SubagentCatalogSnapshot['entries'][number] = {
  kind: 'diagnostic', id: sid('d'), reason: 'corrupt',
}

function catalog(entries: SubagentCatalogSnapshot['entries']): SubagentCatalogSnapshot {
  return { entries, parentAvailable: true, state: 'ready', error: null }
}

function summary(id: SessionId, partial: Partial<SessionSummary> = {}): SessionSummary {
  return { id, displayTitle: id, running: false, updatedAt: 0, ...partial } as SessionSummary
}

describe('deriveSubagentForest', () => {
  it('projects direct children in catalog order with depth 0', () => {
    const rows = deriveSubagentForest(
      sid('root'),
      { [sid('root')]: catalog([CHILD_A, CHILD_B]) },
      new Set(),
      {},
    )
    expect(rows.map(row => row.id)).toEqual([sid('a'), sid('b')])
    expect(rows[0]).toMatchObject({
      parentId: sid('root'), label: 'worker A', mode: 'continuable',
      activity: 'running', hasChildren: true, depth: 0,
    })
    expect(rows[1]).toMatchObject({ label: 'task B', mode: 'one-shot', activity: 'inactive', depth: 0 })
  })

  it('recurses into expanded branches and not into collapsed ones', () => {
    const catalogs = {
      [sid('root')]: catalog([CHILD_A]),
      [sid('a')]: catalog([CHILD_B]),
    }
    const collapsed = deriveSubagentForest(sid('root'), catalogs, new Set(), {})
    expect(collapsed.map(row => row.id)).toEqual([sid('a')])
    const expanded = deriveSubagentForest(sid('root'), catalogs, new Set([sid('a')]), {})
    expect(expanded.map(row => row.id)).toEqual([sid('a'), sid('b')])
    expect(expanded[1]?.depth).toBe(1)
  })

  it('renders diagnostics as their own row', () => {
    const rows = deriveSubagentForest(
      sid('root'),
      { [sid('root')]: catalog([CHILD_A, DIAGNOSTIC]) },
      new Set(),
      {},
    )
    expect(rows[1]).toMatchObject({ id: sid('d'), mode: 'diagnostic', reason: 'corrupt' })
  })

  it('falls back to the child id when the catalog carries no label', () => {
    const entry = { kind: 'child' as const, id: sid('x'), activity: 'inactive' as const, hasChildren: false, mode: 'one-shot' as const }
    const rows = deriveSubagentForest(sid('root'), { [sid('root')]: catalog([entry]) }, new Set(), {})
    expect(rows[0]?.label).toBe('x')
  })

  it('carries the lineage running/descendant counts from the session summaries', () => {
    const summaries = {
      [sid('a')]: summary(sid('a')),
      [sid('a1')]: summary(sid('a1'), { parentId: sid('a'), origin: 'subagent', running: true }),
      [sid('a2')]: summary(sid('a2'), { parentId: sid('a'), origin: 'subagent', running: false }),
    }
    const rows = deriveSubagentForest(
      sid('root'),
      { [sid('root')]: catalog([CHILD_A]) },
      new Set(),
      summaries,
    )
    expect(rows[0]).toMatchObject({ descendantCount: 2, runningDescendantCount: 1 })
  })

  it('yields no rows when the root catalog is not loaded yet', () => {
    expect(deriveSubagentForest(sid('root'), {}, new Set(), {})).toEqual([])
  })
})
