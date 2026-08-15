// File-mutation toolview registrant: the keyed toolview hole for the `edit`
// and `write` tools. The row composes the shared ToolRow (chrome, running
// sweep, whole-row expand) and feeds it the applied diff as ToolRow's `diff`
// card material, so the change renders through DiffBlock in the collapsed-by-
// default expanded body — the same unified interaction every other card row
// has. The summary stays a path link (the file-tool interaction) that opens
// through the host; an errored mutation (write/edit return no diff on
// `result.isError`) keeps the model-facing error text on ToolRow's Output
// section, its first line in the collapsed summary.
//
// Diff review: a SETTLED write/edit call additionally drives ToolRow's
// `diffReview` slot — per-hunk accept/reject verdicts. Reject reverts the
// hunk on disk through `host.applyPatch` (direction `revert`; the operator's
// click is the authorization) and drops the hunk from the display; accept
// keeps the applied change. Created-file hunks (oldText null) are not
// revertible in v1 and show a note instead of the reject button. The api
// client and session id arrive through the toolview's inject face.

import { useMemo, useState } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import { IconEditOutline16 } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import type { ToolCallViewProps } from '../../contract/slots.ts'
import { diffCardModel } from '../models/diff-card-model.ts'
import { toolRowModel } from '../models/tool-call-model.ts'
import { reviewableHunks, type HunkVerdict, type ReviewableHunk } from '../models/diff-review-model.ts'
import { ToolRow } from '../components/ToolRow.tsx'
import type { DiffReviewProps } from './diff-review.tsx'
import { CONVERSATION_NS as NS } from '../../locale.ts'

/** Full row props: the toolview runtime share, the review inject face, and the standard locale seat. */
type FileMutationRowProps = ToolCallViewProps
  & FileMutationInjected
  & PropsLocale<'conversation'>

/**
 * The review inject face: the api client's host patch method plus the session
 * whose workspace resolves the hunk path. Structural so the bundle keeps no
 * value edge to the connection package. Direction `apply` lands a STAGED hunk
 * (the operator's Accept is the authorization); `revert` undoes an applied one.
 */
export interface FileMutationInjected {
  api: {
    host: {
      applyPatch(
        payload: {
          sessionId: SessionId
          hunk: { path: string; oldText: string | null; newText: string }
          direction: 'apply' | 'revert'
        },
        signal: AbortSignal,
      ): Promise<{ result: { ok: boolean; error: { message: string } } }>
    }
  }
  sessionId: SessionId
}

/** Reject one hunk: revert it on disk, then record the verdict. */
async function rejectHunk(
  api: FileMutationInjected['api'],
  sessionId: SessionId,
  hunk: ReviewableHunk,
  setVerdicts: React.Dispatch<React.SetStateAction<ReadonlyMap<number, HunkVerdict>>>,
  setPending: React.Dispatch<React.SetStateAction<ReadonlySet<number>>>,
  setError: (message: string | null) => void,
): Promise<void> {
  setPending(previous => new Set(previous).add(hunk.index))
  setError(null)
  try {
    const response = await api.host.applyPatch({
      sessionId,
      hunk: { path: hunk.path, oldText: hunk.oldText, newText: hunk.newText },
      direction: 'revert',
    }, new AbortController().signal)
    if (!response.result.ok) throw new Error(response.result.error.message)
    setVerdicts(previous => new Map(previous).set(hunk.index, 'rejected'))
  } catch (error) {
    setError(error instanceof Error ? error.message : String(error))
  } finally {
    setPending((previous) => {
      const next = new Set(previous)
      next.delete(hunk.index)
      return next
    })
  }
}

/** Accept one STAGED hunk: land it on disk through the forward apply path. */
async function acceptStagedHunk(
  api: FileMutationInjected['api'],
  sessionId: SessionId,
  hunk: ReviewableHunk,
  setVerdicts: React.Dispatch<React.SetStateAction<ReadonlyMap<number, HunkVerdict>>>,
  setPending: React.Dispatch<React.SetStateAction<ReadonlySet<number>>>,
  setError: (message: string | null) => void,
): Promise<void> {
  setPending(previous => new Set(previous).add(hunk.index))
  setError(null)
  try {
    const response = await api.host.applyPatch({
      sessionId,
      hunk: { path: hunk.path, oldText: hunk.oldText, newText: hunk.newText },
      direction: 'apply',
    }, new AbortController().signal)
    if (!response.result.ok) throw new Error(response.result.error.message)
    setVerdicts(previous => new Map(previous).set(hunk.index, 'accepted'))
  } catch (error) {
    setError(error instanceof Error ? error.message : String(error))
  } finally {
    setPending((previous) => {
      const next = new Set(previous)
      next.delete(hunk.index)
      return next
    })
  }
}

/**
 * File-mutation row: icon + {Edit,Write} · {path} in the shared ToolRow chrome,
 * with the applied diff as the row's collapsed-by-default card body — and, for
 * a settled call, the per-hunk review surface. The summary is a path link (a
 * file tool's interaction); the host's `openFile` resolves it against the
 * session cwd, so this passes the tool's own path verbatim. An errored
 * mutation has no diff card, so ToolRow surfaces the model-facing error text
 * through its Output section and its first line in the collapsed summary.
 */
export function FileMutationRow({ toolName, block, cwd, openFile, inspect, api, sessionId, t }: FileMutationRowProps) {
  const model = toolRowModel(toolName, block, cwd)
  const diff = diffCardModel(block)
  const [verdicts, setVerdicts] = useState<ReadonlyMap<number, HunkVerdict>>(new Map())
  const [pending, setPending] = useState<ReadonlySet<number>>(new Set())
  const [error, setError] = useState<string | null>(null)
  // Review only makes sense once the call settled: the result view's applied
  // hunks are authoritative, and reverting a running call's plan would race
  // the write. `'kind' in block` is the settled discriminator. A STAGED change
  // (held off disk) flips Accept to the forward apply path and Reject to a
  // client-side discard — nothing was written, so there is nothing to revert.
  const settled = 'kind' in block
  const staged = diff?.staged === true
  const hunks = useMemo(
    () => diff === null ? [] : reviewableHunks(diff.card.diffs),
    [diff],
  )
  const review: DiffReviewProps | null = settled && diff !== null && hunks.length > 0
    ? {
      hunks,
      verdicts,
      pending,
      error,
      staged,
      onReject: (index) => {
        const hunk = hunks[index]
        if (hunk === undefined) return
        if (staged) {
          // Nothing was written; discard the hunk locally and end its verdict.
          setVerdicts(previous => new Map(previous).set(index, 'rejected'))
          setError(null)
          return
        }
        void rejectHunk(api, sessionId, hunk, setVerdicts, setPending, setError)
      },
      onAccept: (index) => {
        const hunk = hunks[index]
        if (hunk === undefined) return
        if (staged) {
          void acceptStagedHunk(api, sessionId, hunk, setVerdicts, setPending, setError)
          return
        }
        setVerdicts(previous => new Map(previous).set(index, 'accepted'))
        setError(null)
      },
    }
    : null
  return (
    <ToolRow
      t={t}
      variant={model.variant}
      toolName={toolName}
      icon={<IconEditOutline16 size={14} />}
      title={model.title}
      summary={model.summary}
      body={null}
      output={model.output}
      errorSummary={model.errorSummary}
      diff={diff}
      diffReview={review}
      state={model.state}
      filePath={model.filePath}
      onOpenFile={openFile}
      inspect={inspect}
    />
  )
}

/**
 * The file-mutation rows as a plain registrant plugin following the chat
 * toolview declaration across independent activation and reload lifetimes.
 */
export const fileMutationToolview = {
  name: 'file-mutation-toolview',
  inject: ['slots'],
  /**
   * Register the file-mutation row into the Tool-owned keyed view slot
   * under both mutation tool names, carrying the review inject face.
   * @param ctx - registrant context (disposal rides ctx.effect inside slots.register).
   */
  apply(ctx: Context): void {
    ctx.slots.inject('tool.call.toolview', function* () {
      const injected = (sessionId: SessionId): FileMutationInjected => {
        const connection = ctx.get('connection') as
          | { api: FileMutationInjected['api'] }
          | undefined
        if (connection === undefined) {
          throw new Error('file-mutation-toolview: connection service unavailable')
        }
        return { api: connection.api, sessionId }
      }
      yield ctx.slots.register({ name: 'tool.call.toolview', key: 'edit', locale: NS, inject: injected }, FileMutationRow)
      yield ctx.slots.register({ name: 'tool.call.toolview', key: 'write', locale: NS, inject: injected }, FileMutationRow)
    })
  },
}
