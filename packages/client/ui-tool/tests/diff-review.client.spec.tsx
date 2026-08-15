// @vitest-environment jsdom
/** Diff review: model derivation, the per-hunk review body, and the file-mutation row's verdict wiring through host.applyPatch. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import type { ToolResultNode } from '@deepseek-ai/dsh-client-runtime/client'
import { SessionId } from '@deepseek-ai/dsh-session'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { zh } from '@deepseek-ai/dsh-client-ui-conversation/src/client/locales.ts'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import {
  hunkToDiff, isRevertible, reviewableHunks, visibleHunks,
} from '../src/client/tool/models/diff-review-model.ts'
import { DiffReview } from '../src/client/tool/toolviews/diff-review.tsx'
import { FileMutationRow, type FileMutationInjected } from '../src/client/tool/toolviews/file-mutation-row.tsx'

afterEach(cleanup)

const t = makeTranslate(zh, commonZh)

const HUNKS = [
  { path: 'a.txt', oldText: 'OLD', newText: 'NEW' },
  { path: 'b.txt', oldText: null, newText: 'fresh' },
]

function settled(blockDiffs: { path: string; oldText: string | null; newText: string }[]): ToolResultNode {
  return {
    kind: 'tool-result', seq: 3, time: 3_000, callId: 'w1',
    call: { name: 'write', argsRaw: '{"path":"a.txt","content":"NEW"}' },
    callTime: 2_000, content: [], isError: false, callView: null,
    resultView: { card: 'diff', title: 'Write a.txt', diffs: blockDiffs },
    subCalls: [],
  }
}

function fakeApi(): { api: FileMutationInjected['api']; applyPatch: ReturnType<typeof vi.fn> } {
  const applyPatch = vi.fn(async () => ({ result: { ok: true as const } }))
  return { api: { host: { applyPatch } } as unknown as FileMutationInjected['api'], applyPatch }
}

function rowProps(block: ToolResultNode, api: FileMutationInjected['api']) {
  return {
    toolName: 'write', block, cwd: '/tmp', openFile: vi.fn(), inspect: undefined,
    api, sessionId: SessionId('s-1'), t,
  } as unknown as Parameters<typeof FileMutationRow>[0]
}

describe('diff-review model', () => {
  it('projects hunks in order and marks created-file hunks non-revertible', () => {
    const rows = reviewableHunks(HUNKS)
    expect(rows.map(row => row.index)).toEqual([0, 1])
    expect(isRevertible(rows[0] as never)).toBe(true)
    expect(isRevertible(rows[1] as never)).toBe(false)
    expect(hunkToDiff(rows[0] as never)).toEqual(HUNKS[0])
  })

  it('filters rejected hunks from the visible set', () => {
    const rows = reviewableHunks(HUNKS)
    const visible = visibleHunks(rows, new Map([[0, 'rejected'], [1, 'accepted']]))
    expect(visible.map(row => row.index)).toEqual([1])
  })
})

describe('DiffReview', () => {
  const base = {
    hunks: reviewableHunks(HUNKS),
    verdicts: new Map<number, 'accepted' | 'rejected'>(),
    pending: new Set<number>(),
    error: null,
    onReject: vi.fn(),
    onAccept: vi.fn(),
  }

  it('renders per-hunk rows with Accept/Reject and a created-file note', () => {
    const view = render(<DiffReview {...base} />)
    expect(view.getAllByText('Accept')).toHaveLength(1)
    expect(view.getAllByText('Reject')).toHaveLength(1)
    expect(view.getByText('created — not revertible')).toBeTruthy()
    expect(view.getAllByText('NEW')).toHaveLength(1)
  })

  it('rejects a hunk on click and drops it from the display', () => {
    const onReject = vi.fn()
    const view = render(<DiffReview {...base} onReject={onReject} />)
    fireEvent.click(view.getAllByText('Reject')[0] as HTMLElement)
    expect(onReject).toHaveBeenCalledWith(0)
    view.rerender(<DiffReview {...base} verdicts={new Map([[0, 'rejected']])} />)
    expect(view.getByText('1 hunk reverted')).toBeTruthy()
    expect(view.queryAllByText('Reject')).toHaveLength(0)
  })

  it('shows an accepted verdict without buttons and surfaces errors', () => {
    const view = render(<DiffReview {...base} verdicts={new Map([[0, 'accepted']])} error="drifted" />)
    expect(view.getByText('accepted')).toBeTruthy()
    expect(view.queryAllByText('Reject')).toHaveLength(0)
    expect(view.getByText('drifted')).toBeTruthy()
  })
})

/** Expand the row's disclosure (the review body lives in the expanded region). */
function expandRow(view: ReturnType<typeof render>): void {
  const row = view.container.querySelector('[data-disclosure-row="true"]') as HTMLElement
  fireEvent.click(row)
}

describe('FileMutationRow review wiring', () => {
  it('calls host.applyPatch with the reverted hunk and drops it after ok', async () => {
    const { api, applyPatch } = fakeApi()
    const view = render(<FileMutationRow {...rowProps(settled(HUNKS), api)} />)
    expandRow(view)
    fireEvent.click(view.getAllByText('Reject')[0] as HTMLElement)
    await waitFor(() => { expect(applyPatch).toHaveBeenCalledTimes(1) })
    expect(applyPatch).toHaveBeenCalledWith(
      {
        sessionId: SessionId('s-1'),
        hunk: { path: 'a.txt', oldText: 'OLD', newText: 'NEW' },
        direction: 'revert',
      },
      expect.any(AbortSignal),
    )
    await waitFor(() => { expect(view.getByText('1 hunk reverted')).toBeTruthy() })
  })

  it('surfaces a reject failure instead of dropping the hunk', async () => {
    const { api, applyPatch } = fakeApi()
    applyPatch.mockResolvedValueOnce({ result: { ok: false as const, error: { message: 'patch-conflict: drifted' } } })
    const view = render(<FileMutationRow {...rowProps(settled(HUNKS), api)} />)
    expandRow(view)
    fireEvent.click(view.getAllByText('Reject')[0] as HTMLElement)
    await waitFor(() => { expect(view.getByText('patch-conflict: drifted')).toBeTruthy() })
    expect(view.queryAllByText('Reject')).toHaveLength(1)
  })

  it('does not offer review on a running call', () => {
    // RunningToolCall carries no `kind` — presence of `kind` is the settled
    // discriminator (see diffCardModel), so this fixture mirrors the real shape.
    const running = {
      callId: 'w1', argsRaw: '{"path":"a.txt","content":"NEW"}',
      callView: { card: 'diff' as const, title: 'Write a.txt', diffs: HUNKS },
    }
    const { api } = fakeApi()
    const view = render(<FileMutationRow {...rowProps(running as never, api)} />)
    expandRow(view)
    expect(view.queryAllByText('Reject')).toHaveLength(0)
  })
})
