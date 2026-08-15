// @vitest-environment jsdom
/** SubagentTree: row rendering, status dots, branch expansion refresh, child-open navigation, empty state. */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import type { SessionId, SessionListState } from '@deepseek-ai/dsh-client-runtime/client'
import { zh } from '../src/client/locales.ts'
import { SubagentTree, type SubagentTreeProps } from '../src/client/SubagentTree.tsx'

const sid = (id: string): SessionId => id as SessionId

const t = makeTranslate(zh, {})

interface TreeState {
  subagentsByParent: Record<string, { entries: readonly unknown[]; parentAvailable: boolean }>
  byId: Record<string, unknown>
}

function makeProps(over: Partial<SubagentTreeProps> = {}): SubagentTreeProps & {
  openChild: ReturnType<typeof vi.fn>
  refresh: ReturnType<typeof vi.fn>
} {
  const state: TreeState = {
    subagentsByParent: {
      [sid('root')]: {
        entries: [
          { kind: 'child', id: sid('a'), activity: 'running', hasChildren: true, mode: 'continuable', label: 'worker A' },
          { kind: 'child', id: sid('b'), activity: 'inactive', hasChildren: false, mode: 'one-shot', label: 'task B' },
        ],
        parentAvailable: true,
      },
    },
    byId: {},
  }
  const openChild = vi.fn()
  const refresh = vi.fn()
  const props = {
    sessionId: sid('root'),
    openChild,
    refresh,
    useSessions: ((selector: (state: SessionListState) => unknown) =>
      selector(state as unknown as SessionListState)) as unknown as SubagentTreeProps['useSessions'],
    t,
    ...over,
  }
  return props as SubagentTreeProps & {
    openChild: ReturnType<typeof vi.fn>
    refresh: ReturnType<typeof vi.fn>
  }
}

afterEach(cleanup)

describe('SubagentTree', () => {
  it('renders the child rows with labels, status dots, and mode tags', () => {
    const { getByText, getAllByRole } = render(<SubagentTree {...makeProps()} />)
    expect(getByText('worker A')).toBeTruthy()
    expect(getByText('task B')).toBeTruthy()
    expect(getAllByRole('treeitem')).toHaveLength(2)
    const running = document.querySelector('[data-activity="running"]')
    const quiet = document.querySelector('[data-activity="inactive"]')
    expect(running?.querySelector('[data-state="ongoing"]')).toBeTruthy()
    expect(quiet?.querySelector('[data-state="done"]')).toBeTruthy()
    expect(getByText('可继续')).toBeTruthy()
    expect(getByText('一次性')).toBeTruthy()
  })

  it('opens the child transcript through the standard navigation on click', () => {
    const props = makeProps()
    const view = render(<SubagentTree {...props} />)
    fireEvent.click(view.getByText('task B'))
    expect(props.openChild).toHaveBeenCalledWith({
      parentSessionId: sid('root'),
      childSessionId: sid('b'),
      mode: 'one-shot',
    })
  })

  it('requests the branch catalog when a branch is expanded', async () => {
    const props = makeProps()
    const view = render(<SubagentTree {...props} />)
    fireEvent.click(view.getByLabelText('展开 worker A 的下级子代理'))
    // The component fetches the expanded branch's missing catalog on demand
    // (rows for its children appear once the store carries that catalog).
    await waitFor(() => { expect(props.refresh).toHaveBeenCalledWith(sid('a')) })
    // Expansion is recorded: the toggle flips to the collapse affordance.
    expect(view.getByLabelText('收起 worker A 的下级子代理')).toBeTruthy()
  })

  it('shows the empty hint when the session has no subagents', () => {
    const { getByText } = render(<SubagentTree {...makeProps({
      useSessions: ((selector: (state: SessionListState) => unknown) => selector({
        subagentsByParent: {},
        byId: {},
      } as unknown as SessionListState)) as unknown as SubagentTreeProps['useSessions'],
    })} />)
    expect(getByText('这个会话还没有子代理。')).toBeTruthy()
  })
})
