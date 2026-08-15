// @vitest-environment jsdom
/** Terminal panel: list/open wiring, xterm input → terminal.send, read-poll rendering, close. */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import type { SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import { zh } from '../src/client/locales.ts'
import { TerminalPanel, type TerminalViewInjected } from '../src/client/TerminalPanel.tsx'
import type { TerminalApiFace } from '../src/client/terminal-face.ts'

interface FakeTerminalInstance {
  onDataHandler: ((data: string) => void) | undefined
  write: ReturnType<typeof vi.fn>
  dispose: ReturnType<typeof vi.fn>
  open: ReturnType<typeof vi.fn>
}

const { FakeTerminal, fakeTerminalInstances } = vi.hoisted(() => {
  const instances: FakeTerminalInstance[] = []
  class FakeTerminal {
    onDataHandler: ((data: string) => void) | undefined
    write = vi.fn()
    dispose = vi.fn()
    open = vi.fn(() => {})
    constructor() {
      instances.push(this)
    }
    onData(handler: (data: string) => void): void {
      this.onDataHandler = handler
    }
  }
  return { FakeTerminal, fakeTerminalInstances: instances }
})

vi.mock('xterm', () => ({ Terminal: FakeTerminal }))

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  fakeTerminalInstances.length = 0
})

const t = makeTranslate(zh, {})

function fakeApi(): { api: TerminalApiFace; calls: Record<string, ReturnType<typeof vi.fn>> } {
  const terminals: Array<{ sessionId: string; type: string; name?: string; status: { kind: 'running' } }> = []
  const calls = {
    list: vi.fn(async () => ({
      result: { ok: true as const, value: { items: [...terminals] } },
    })),
    open: vi.fn(async (payload: { name?: string; type: string }) => {
      const record = { sessionId: 'pty-1', type: payload.type, ...payload.name !== undefined ? { name: payload.name } : {}, status: { kind: 'running' as const } }
      terminals.push(record)
      return { result: { ok: true as const, value: { ...record, motd: 'ready\n' } } }
    }),
    read: vi.fn(async () => ({
      result: {
        ok: true as const,
        value: { text: 'hello\n', totalLines: 1, lineBegin: 0, lineEnd: 1, truncated: false },
      },
    })),
    send: vi.fn(async () => ({
      result: {
        ok: true as const,
        value: {
          sessionId: 'pty-1', viewport: '', waitReason: 'stdin_read' as const,
          sessionStatus: { kind: 'running' as const },
        },
      },
    })),
    close: vi.fn(async (payload: { terminalId: string }) => {
      const index = terminals.findIndex(t => t.sessionId === payload.terminalId)
      if (index >= 0) terminals.splice(index, 1)
      return {
        result: { ok: true as const, value: { sessionId: payload.terminalId, outcome: 'closed' as const } },
      }
    }),
  }
  const api: TerminalApiFace = {
    list: calls.list,
    open: calls.open,
    read: calls.read,
    send: calls.send,
    close: calls.close,
  }
  return { api, calls }
}

const props = (api: TerminalApiFace, onSystem: () => Promise<void> = async () => {}): TerminalViewInjected & { t: typeof t } => ({
  api,
  sessionId: 's-1' as SessionId,
  openSystemTerminal: onSystem,
  t,
})

describe('TerminalPanel', () => {
  it('shows the empty hint and opens a terminal through the api', async () => {
    const { api, calls } = fakeApi()
    const view = render(<TerminalPanel {...props(api)} />)
    expect(view.getByText('打开终端')).toBeTruthy()
    expect(view.getByText('还没有终端——打开一个开始。')).toBeTruthy()

    fireEvent.click(view.getByText('打开终端'))
    await waitFor(() => { expect(calls.open).toHaveBeenCalledWith(
      { sessionId: 's-1' as SessionId, type: 'shell', name: 'ui-1' },
    ) })
    await waitFor(() => { expect(calls.list).toHaveBeenCalled() })
    expect(view.getByText('ui-1')).toBeTruthy()
  })

  it('routes xterm input through terminal.send on Enter', async () => {
    const { api, calls } = fakeApi()
    const view = render(<TerminalPanel {...props(api)} />)
    fireEvent.click(view.getByText('打开终端'))
    await waitFor(() => { expect(fakeTerminalInstances.length).toBeGreaterThan(0) })
    const term = fakeTerminalInstances[0]
    term?.onDataHandler?.('ls -la')
    term?.onDataHandler?.('\r')
    await waitFor(() => {
      expect(calls.send).toHaveBeenCalledWith(
        { sessionId: 's-1' as SessionId, terminalId: 'pty-1', text: 'ls -la', submit: true },
      )
    })
  })

  it('polls the scrollback and writes unseen output into xterm', async () => {
    vi.useFakeTimers()
    const { api, calls } = fakeApi()
    const view = render(<TerminalPanel {...props(api)} />)
    fireEvent.click(view.getByText('打开终端'))
    await vi.advanceTimersByTimeAsync(400)
    expect(calls.read).toHaveBeenCalledWith(
      { sessionId: 's-1' as SessionId, terminalId: 'pty-1', offset: 0, count: 500 },
    )
    const term = fakeTerminalInstances[0]
    expect(term?.write).toHaveBeenCalledWith('hello\n')
  })

  it('closes the active terminal through the api', async () => {
    const { api, calls } = fakeApi()
    const view = render(<TerminalPanel {...props(api)} />)
    fireEvent.click(view.getByText('打开终端'))
    await waitFor(() => { expect(view.getByText('ui-1')).toBeTruthy() })
    fireEvent.click(view.getByLabelText('关闭终端'))
    await waitFor(() => {
      expect(calls.close).toHaveBeenCalledWith(
        { sessionId: 's-1' as SessionId, terminalId: 'pty-1' },
      )
    })
  })

  it('opens the OS system terminal at the session project directory', async () => {
    const onSystem = vi.fn(async () => {})
    const view = render(<TerminalPanel {...props(fakeApi().api, onSystem)} />)
    fireEvent.click(view.getByText('系统终端'))
    await waitFor(() => { expect(onSystem).toHaveBeenCalledTimes(1) })
  })
})
