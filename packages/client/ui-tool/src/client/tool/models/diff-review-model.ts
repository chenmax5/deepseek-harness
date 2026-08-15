/**
 * Pure review-state projection for the diff-review surface: the wire hunks
 * become review rows, created-file hunks are marked non-revertible, and the
 * rejected set filters what still renders. No React, no RPC — the state
 * transitions live in the toolview, the derivation here.
 * @module @deepseek-ai/dsh-client-ui-tool/diff-review-model
 */

import type { DiffHunk } from '@deepseek-ai/dsh-client-ui-primitives'

/** One review row: the wire hunk plus its display index (the RPC addresses hunks by index). */
export interface ReviewableHunk {
  readonly index: number
  readonly path: string
  readonly oldText: string | null
  readonly newText: string
}

/** One operator verdict per hunk; rejected hunks were reverted server-side. */
export type HunkVerdict = 'accepted' | 'rejected'

/**
 * Project the wire hunks into stable review rows.
 * @param diffs - the narrowed `card:'diff'` hunks.
 * @returns the rows in wire order.
 */
export function reviewableHunks(diffs: readonly DiffHunk[]): ReviewableHunk[] {
  return diffs.map((hunk, index) => ({
    index,
    path: hunk.path,
    oldText: hunk.oldText,
    newText: hunk.newText,
  }))
}

/**
 * A created-file hunk (`oldText` null) cannot be reverted in v1: the fs seam
 * has no delete, so the review surface hides its Reject affordance.
 * @param hunk - the review row.
 * @returns whether rejection is possible.
 */
export function isRevertible(hunk: ReviewableHunk): boolean {
  return hunk.oldText !== null
}

/**
 * The hunks that still render after rejection: rejected rows drop from the
 * diff (their change was undone on disk), accepted and undecided rows stay.
 * @param hunks - all review rows.
 * @param verdicts - current per-hunk verdicts.
 * @returns the surviving rows in wire order.
 */
export function visibleHunks(
  hunks: readonly ReviewableHunk[],
  verdicts: ReadonlyMap<number, HunkVerdict>,
): ReviewableHunk[] {
  return hunks.filter(hunk => verdicts.get(hunk.index) !== 'rejected')
}

/**
 * The single-hunk DiffBlock material for one review row (the primitive renders
 * one entry per `diffs` element, so each row owns its own block).
 * @param hunk - the review row.
 * @returns the primitive's hunk shape.
 */
export function hunkToDiff(hunk: ReviewableHunk): DiffHunk {
  return { path: hunk.path, oldText: hunk.oldText, newText: hunk.newText }
}
