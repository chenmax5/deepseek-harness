/**
 * Subagent tree view: a conversation view tab rendering the current session's
 * subagent forest from the session-store catalogs — each row shows the child's
 * label, running/quiet status dot, mode tag, expandable branch chevron, and
 * the running-descendant count, so parallel work is visible at a glance.
 * Clicking a child opens its transcript through the standard subagent
 * navigation (the result-jump path the catalog action shares).
 */

import { useEffect, useMemo, useState } from 'react'
import {
  IconChevronDownOutline14, IconChevronRightOutline14, StateDot,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { SessionId, SubagentAddress } from '@deepseek-ai/dsh-client-runtime/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { NS } from './locales.ts'
import { deriveSubagentForest, type SubagentTreeNode } from './subagent-tree.ts'
import css from './SubagentTree.module.css'

/** Business actions supplied by the slot registration. */
export interface SubagentTreeInjected {
  /** Open the child's transcript (standard subagent navigation). */
  openChild: (address: SubagentAddress) => void
  /** Fetch/refresh one parent's subagent catalog. */
  refresh: (parentSessionId: SessionId) => void
}

/** Full props for the conversation subagent view tab. */
export type SubagentTreeProps =
  SubagentTreeInjected & PropsRuntime<'conversation.view'> & PropsLocale<typeof NS>

/** Render one row's status dot: running = ongoing chase, quiet = done. */
function statusDot(row: SubagentTreeNode) {
  return row.activity === 'running'
    ? <StateDot state="ongoing" size={10} className={css.dot} />
    : <StateDot state="done" size={10} className={css.dot} />
}

/**
 * The subagent tree panel.
 * @param props - open/refresh actions, the session kit, and the locale seat.
 */
export function SubagentTree({ openChild, refresh, sessionId, useSessions, t }: SubagentTreeProps) {
  const catalogs = useSessions(state => state.subagentsByParent)
  const summaries = useSessions(state => state.byId)
  const [expanded, setExpanded] = useState<ReadonlySet<SessionId>>(new Set())

  // Fetch the root catalog on mount/session change; expanded branches whose
  // catalog is not yet loaded fetch on demand (the store notify re-derives).
  useEffect(() => {
    refresh(sessionId)
  }, [refresh, sessionId])
  useEffect(() => {
    for (const id of expanded) {
      if (catalogs[id] === undefined) refresh(id)
    }
  }, [expanded, catalogs, refresh])

  const toggle = (id: SessionId): void => {
    setExpanded((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const rows = useMemo(
    () => deriveSubagentForest(sessionId, catalogs, expanded, summaries),
    [sessionId, catalogs, expanded, summaries],
  )

  if (rows.length === 0) {
    return <div className={css.empty}>{t('view.empty')}</div>
  }

  return (
    <div className={css.panel} role="tree" aria-label={t('tree.aria')}>
      {rows.map((row) => {
        // A const narrows into the click closure (property narrowing does not).
        const addressMode = row.mode === 'diagnostic' ? null : row.mode
        return (
          <div
            key={`${row.id}-${row.depth}`}
            role="treeitem"
            aria-level={row.depth + 1}
            aria-expanded={row.hasChildren ? expanded.has(row.id) : undefined}
            className={css.row}
            style={{ paddingLeft: `${row.depth * 18}px` }}
            data-subagent-row
            data-activity={row.activity}
          >
            {row.hasChildren
              ? (
                <button
                  type="button"
                  className={css.toggle}
                  aria-label={expanded.has(row.id)
                    ? t('branch.collapse', { label: row.label })
                    : t('branch.expand', { label: row.label })}
                  onClick={() => { toggle(row.id) }}
                >
                  {expanded.has(row.id)
                    ? <IconChevronDownOutline14 />
                    : <IconChevronRightOutline14 />}
                </button>
              )
              : <span className={css.spacer} />}
            {statusDot(row)}
            {addressMode === null
              ? <span className={css.diagnostic}>{t(`diagnostic.${row.reason ?? 'unavailable'}`)}</span>
              : (
                <button
                  type="button"
                  className={css.child}
                  onClick={() => {
                    openChild({
                      parentSessionId: row.parentId,
                      childSessionId: row.id,
                      mode: addressMode,
                    })
                  }}
                >
                  {row.label}
                </button>
              )}
            {row.mode !== 'diagnostic' && (
              <span className={css.meta}>
                {row.mode === 'one-shot' ? t('mode.oneShot') : t('mode.continuable')}
              </span>
            )}
            {row.runningDescendantCount > 0 && (
              <span className={css.running}>
                {t(row.runningDescendantCount === 1 ? 'count.running.one' : 'count.running.other', { count: row.runningDescendantCount })}
              </span>
            )}
          </div>
        )
      })}
    </div>
  )
}
