// Diff-review body for a settled write/edit call: one per-hunk row with
// accept/reject verdicts and a single-hunk DiffBlock, fed by the toolview's
// review state. Rejected hunks drop out (their change was reverted on disk);
// accepted and undecided hunks keep their diff. Labels are hardcoded English
// like the row's own "Inspect" affordance — the surrounding copy comes from
// the conversation locale, and this surface ships no namespace of its own.

import { DiffBlock } from '@deepseek-ai/dsh-client-ui-primitives'
import {
  hunkToDiff, isRevertible, visibleHunks,
  type HunkVerdict, type ReviewableHunk,
} from '../models/diff-review-model.ts'
import css from './DiffReview.module.css'

/** The review body's injected face (the toolview owns the state machine). */
export interface DiffReviewProps {
  /** All wire hunks of the settled call, in order. */
  hunks: readonly ReviewableHunk[]
  /** Current per-hunk verdicts (accepted keeps the change; rejected was reverted). */
  verdicts: ReadonlyMap<number, HunkVerdict>
  /** Hunks with an in-flight reject RPC (buttons disabled). */
  pending: ReadonlySet<number>
  /** Last reject failure, shown above the rows. */
  error: string | null
  /**
   * The change is staged, not applied: Accept lands the hunk through
   * `host.applyPatch(apply)`, Reject discards it (nothing was written).
   */
  staged?: boolean
  /** Reject one hunk (server-side revert of the applied change; staged: discard). */
  onReject: (index: number) => void
  /** Accept one hunk (applied: keep; staged: land through host.applyPatch). */
  onAccept: (index: number) => void
}

/**
 * Render the per-hunk review rows.
 * @param props - hunks, verdicts, pending set, error, and the verdict callbacks.
 * @returns the review element tree.
 */
export function DiffReview({
  hunks,
  verdicts,
  pending,
  error,
  staged,
  onReject,
  onAccept,
}: DiffReviewProps): React.JSX.Element {
  const visible = visibleHunks(hunks, verdicts)
  const rejectedCount = hunks.length - visible.length
  return (
    <div className={css.review}>
      {staged === true && <div className={css.reviewNote}>staged — awaiting approval</div>}
      {visible.map((hunk) => {
        const decided = verdicts.get(hunk.index)
        return (
          <div key={hunk.index} className={css.reviewHunk}>
            <div className={css.reviewBar}>
              <span className={css.reviewPath}>{hunk.path}</span>
              <span className={css.reviewActions}>
                {decided === 'accepted'
                  ? <span className={css.reviewNote}>accepted</span>
                  : isRevertible(hunk) || staged === true
                    ? (
                      <>
                        <button
                          type="button"
                          className={css.reviewButton}
                          disabled={pending.has(hunk.index)}
                          onClick={() => { onAccept(hunk.index) }}
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          className={`${css.reviewButton} ${css.reviewReject}`}
                          disabled={pending.has(hunk.index)}
                          onClick={() => { onReject(hunk.index) }}
                        >
                          {pending.has(hunk.index) ? 'Working…' : 'Reject'}
                        </button>
                      </>
                    )
                    : <span className={css.reviewNote}>created — not revertible</span>}
              </span>
            </div>
            <DiffBlock diffs={[hunkToDiff(hunk)]} maxLines={Infinity} className={css.reviewDiff} />
          </div>
        )
      })}
      {rejectedCount > 0 && (
        <div className={css.reviewSummary}>
          {rejectedCount} hunk{rejectedCount === 1 ? '' : 's'} {staged === true ? 'discarded' : 'reverted'}
        </div>
      )}
      {error !== null && <div className={css.reviewError}>{error}</div>}
    </div>
  )
}
