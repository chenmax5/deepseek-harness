/**
 * Pure subagent-forest derivation for the conversation subagent view: the
 * session-store subagent catalogs (per-parent, fetched on demand) projected
 * into a depth-annotated pre-order row list. Each row carries the child's
 * durable facts plus the running-descendant total derived from the session
 * list lineage, so the panel renders a tree of parallel work with status and
 * result counts without any RPC at render time.
 * @module @deepseek-ai/dsh-client-ui-subagent/subagent-tree
 */

import {
  indexSubagentDescendants,
  type SessionId,
  type SubagentCatalogSnapshot,
  type SessionSummary,
} from '@deepseek-ai/dsh-client-runtime/client'

/** One rendered subagent tree row. */
export interface SubagentTreeNode {
  /** Child session id (the jump target). */
  readonly id: SessionId
  /** The parent whose catalog produced this row. */
  readonly parentId: SessionId
  /** Display label (the catalog's, falling back to the id). */
  readonly label: string
  /** Durable child kind. */
  readonly mode: 'one-shot' | 'continuable' | 'diagnostic'
  /** Diagnostic reason, present only for `mode: 'diagnostic'`. */
  readonly reason?: 'corrupt' | 'unsupported' | 'unavailable'
  /** Driver activity sampled by the host. */
  readonly activity: 'running' | 'inactive'
  /** Whether the child has durable direct descendants (an expandable branch). */
  readonly hasChildren: boolean
  /** Pre-order depth from the root session (0 = a direct child). */
  readonly depth: number
  /** All subagent-origin descendants under this child, per the list lineage. */
  readonly descendantCount: number
  /** Descendants whose exact session summary is currently running. */
  readonly runningDescendantCount: number
}

/**
 * Project one session's subagent forest as a pre-order row list.
 *
 * The root catalog and every expanded branch's catalog come from the session
 * store (`subagentsByParent`); a branch whose catalog has not been fetched yet
 * simply contributes no rows — the caller refreshes it and re-derives when it
 * arrives. Diagnostics render as their own row so the operator sees the
 * failure even when the child transcript is unreadable.
 *
 * @param root - the session whose subagents this view shows.
 * @param catalogs - per-parent catalogs from the session store.
 * @param expanded - branch ids whose children are currently shown.
 * @param summaries - retained session summaries (for lineage running counts).
 * @returns the visible rows in pre-order (parents before children).
 */
export function deriveSubagentForest(
  root: SessionId,
  catalogs: Readonly<Record<SessionId, SubagentCatalogSnapshot>>,
  expanded: ReadonlySet<SessionId>,
  summaries: Readonly<Record<SessionId, SessionSummary>>,
): SubagentTreeNode[] {
  const rows: SubagentTreeNode[] = []
  const descendants = indexSubagentDescendants(summaries)
  const visit = (parentId: SessionId, depth: number): void => {
    const catalog = catalogs[parentId]
    if (catalog === undefined) return
    for (const entry of catalog.entries) {
      if (entry.kind === 'diagnostic') {
        rows.push({
          id: entry.id,
          parentId,
          label: entry.id,
          mode: 'diagnostic',
          reason: entry.reason,
          activity: 'inactive',
          hasChildren: false,
          depth,
          descendantCount: 0,
          runningDescendantCount: 0,
        })
        continue
      }
      const lineage = descendants.get(entry.id)
      rows.push({
        id: entry.id,
        parentId,
        label: entry.label ?? entry.id,
        mode: entry.mode,
        activity: entry.activity,
        hasChildren: entry.hasChildren,
        depth,
        descendantCount: lineage?.count ?? 0,
        runningDescendantCount: lineage?.runningCount ?? 0,
      })
      if (entry.hasChildren && expanded.has(entry.id)) visit(entry.id, depth + 1)
    }
  }
  visit(root, 0)
  return rows
}
