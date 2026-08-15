/**
 * Desktop action mapping: new-session creates through the api, open-workspace
 * picks then adopts, permission-preset executes the host command, and the
 * session actions (activate-session / open-session / deep-link-open) drive the
 * sessions seam. Unknown actions fail loudly.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { SessionSwitchRow } from '../src/client/session-switch.ts'
import { runDesktopAction, type DesktopActionFace } from '../src/client/actions.ts'

const SESSION_ID = SessionId('s-1')

function row(overrides: Partial<SessionSwitchRow> = {}): SessionSwitchRow {
  return {
    sessionId: SESSION_ID,
    title: 'First',
    updatedAt: 0,
    current: false,
    ...overrides,
  }
}

function fakeFace(options: { rows?: readonly SessionSwitchRow[] } = {}): {
  face: DesktopActionFace
  createSession: ReturnType<typeof vi.fn>
  pickDirectory: ReturnType<typeof vi.fn>
  createWorkspace: ReturnType<typeof vi.fn>
  executeCommand: ReturnType<typeof vi.fn>
  list: ReturnType<typeof vi.fn>
  open: ReturnType<typeof vi.fn>
  startSession: ReturnType<typeof vi.fn>
} {
  const createSession = vi.fn(async () => ({ rpcId: SESSION_ID, result: { ok: true, value: { sessionId: SESSION_ID } } }))
  const pickDirectory = vi.fn(async () => ({ rpcId: SESSION_ID, result: { ok: true, value: { path: '/tmp/ws' } } }))
  const createWorkspace = vi.fn(async ({ path }: { path: string }) => ({ workspaceId: `w:${path}` }))
  const executeCommand = vi.fn(async () => ({ ok: true }))
  const list = vi.fn(() => options.rows ?? [])
  const open = vi.fn()
  const startSession = vi.fn()
  return {
    face: {
      api: {
        sessions: { create: createSession },
        host: { pickDirectory },
      } as unknown as DesktopActionFace['api'],
      commands: { execute: executeCommand },
      sessions: { list, open, startSession, createWorkspace },
    },
    createSession,
    pickDirectory,
    createWorkspace,
    executeCommand,
    list,
    open,
    startSession,
  }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('runDesktopAction', () => {
  it('creates a session for new-session', async () => {
    const { face, createSession } = fakeFace()
    const result = await runDesktopAction({ kind: 'new-session' }, face, SESSION_ID)
    expect(result.ok).toBe(true)
    expect(createSession).toHaveBeenCalledWith({})
  })

  it('picks then adopts a workspace for open-workspace, reporting cancellation', async () => {
    const { face, pickDirectory, createWorkspace } = fakeFace()
    const result = await runDesktopAction({ kind: 'open-workspace' }, face, SESSION_ID)
    expect(result.ok).toBe(true)
    expect(pickDirectory).toHaveBeenCalled()
    expect(createWorkspace).toHaveBeenCalledWith({ path: '/tmp/ws' })

    pickDirectory.mockResolvedValueOnce({ rpcId: SESSION_ID, result: { ok: true, value: { path: null } } })
    const outcome = await runDesktopAction({ kind: 'open-workspace' }, face, SESSION_ID)
    expect(outcome.message).toBe('open-workspace:cancelled')
    expect(createWorkspace).toHaveBeenCalledTimes(1)
  })

  it('executes the permission host command for permission-preset', async () => {
    const { face, executeCommand } = fakeFace()
    const result = await runDesktopAction({ kind: 'permission-preset' }, face, SESSION_ID)
    expect(result.ok).toBe(true)
    expect(executeCommand).toHaveBeenCalledWith(SESSION_ID, '/permission')
  })

  it('fails permission-preset without a session', async () => {
    const { face, executeCommand } = fakeFace()
    const result = await runDesktopAction({ kind: 'permission-preset' }, face, undefined)
    expect(result.ok).toBe(false)
    expect(result.message).toBe('permission-preset:no-session')
    expect(executeCommand).not.toHaveBeenCalled()
  })

  it('opens the nth switch row for activate-session (1-based)', async () => {
    const { face, open } = fakeFace({
      rows: [
        row({ sessionId: SessionId('s-1'), title: 'One' }),
        row({ sessionId: SessionId('s-2'), title: 'Two' }),
      ],
    })
    const result = await runDesktopAction({ kind: 'activate-session', index: 2 }, face, SESSION_ID)
    expect(result.ok).toBe(true)
    expect(open).toHaveBeenCalledWith(SessionId('s-2'))
  })

  it('fails activate-session out of range', async () => {
    const { face, open } = fakeFace({ rows: [row()] })
    const result = await runDesktopAction({ kind: 'activate-session', index: 9 }, face, SESSION_ID)
    expect(result.ok).toBe(false)
    expect(result.message).toBe('activate-session:no-session-9')
    expect(open).not.toHaveBeenCalled()
  })

  it('opens a listed session for open-session and rejects unknown ids', async () => {
    const { face, open } = fakeFace({ rows: [row({ sessionId: SessionId('s-2') })] })
    const ok = await runDesktopAction({ kind: 'open-session', sessionId: 's-2' }, face, SESSION_ID)
    expect(ok.ok).toBe(true)
    expect(open).toHaveBeenCalledWith(SessionId('s-2'))

    const unknown = await runDesktopAction({ kind: 'open-session', sessionId: 's-9' }, face, SESSION_ID)
    expect(unknown.ok).toBe(false)
    expect(unknown.message).toBe('open-session:unknown-s-9')
  })

  it('waits for a deep-link session to appear, then opens it', async () => {
    const { face, open, list } = fakeFace()
    list.mockReturnValueOnce([]).mockReturnValueOnce([row({ sessionId: SessionId('s-2') })])
    const result = await runDesktopAction({ kind: 'deep-link-open', session: 's-2' }, face, SESSION_ID)
    expect(result.ok).toBe(true)
    expect(open).toHaveBeenCalledWith(SessionId('s-2'))
  })

  it('times out when a deep-link session never appears', async () => {
    vi.useFakeTimers()
    const { face, open } = fakeFace({ rows: [] })
    const pending = runDesktopAction({ kind: 'deep-link-open', session: 's-2' }, face, SESSION_ID)
    await vi.advanceTimersByTimeAsync(10_000)
    const result = await pending
    expect(result.ok).toBe(false)
    expect(result.message).toBe('deep-link-open:session-not-found:s-2')
    expect(open).not.toHaveBeenCalled()
  })

  it('creates the workspace and starts a session for a workspace deep link', async () => {
    const { face, createWorkspace, startSession } = fakeFace()
    const result = await runDesktopAction({ kind: 'deep-link-open', workspace: '/tmp/ws' }, face, SESSION_ID)
    expect(result.ok).toBe(true)
    expect(createWorkspace).toHaveBeenCalledWith({ path: '/tmp/ws' })
    expect(startSession).toHaveBeenCalledWith('w:/tmp/ws')
  })

  it('reports focus-only for a deep link without targets', async () => {
    const { face } = fakeFace()
    const result = await runDesktopAction({ kind: 'deep-link-open' }, face, SESSION_ID)
    expect(result.ok).toBe(true)
    expect(result.message).toBe('deep-link-open:focus-only')
  })

  it('fails loudly for unknown actions', async () => {
    const result = await runDesktopAction({ kind: 'nonsense' } as never, fakeFace().face, SESSION_ID)
    expect(result.ok).toBe(false)
    expect(result.message).toContain('nonsense')
  })
})
