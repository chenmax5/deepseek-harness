// @vitest-environment jsdom
/** Terminal panel: list/open wiring, keystroke forwarding, raw-output poll rendering, resize, close. */

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import type { SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import { zh } from '../src/client/locales.ts'
import { TerminalPanel, type TerminalViewInjected } from '../src/client/TerminalPanel.tsx'
import type { TerminalApiFace } from '../src/client/terminal-face.ts'

interface FakeTerminalInstance {
  cols: number
  rows: number
  onDataHandler: ((data: string) => void) | undefined
  onResizeHandler: ((size: { cols: number; rows: number }) => void) | undefined
  write: ReturnType<typeof vi.fn>
  clear: ReturnType<typeof vi.fn>
  resize: ReturnType<typeof vi.fn>
  dispose: ReturnType<typeof vi.fn>
  open: ReturnType<typeof vi.fn>
}

const { FakeTerminal, fakeTerminalInstances } = vi.hoisted(() => {
  const instances: FakeTerminalInstance[] = []
  class FakeTerminal {
    cols = 80
    rows = 24
    onDataHandler: ((data: string) => void) | undefined
    onResizeHandler: ((size: { cols: number; rows: number }) => void) | undefined
    write = vi.fn()
    clear = vi.fn()
    resize = vi.fn((cols: number, rows: number) => { this.cols = cols; this.rows = rows })
    dispose = vi.fn()
    open = vi.fn(() => {})
    constructor() {
      instances.push(this)
    }
    onData(handler: (data: string) => void): void {
      this.onDataHandler = handler
    }
    onResize(handler: (size: { cols: number; rows: number }) => void): void {
      this.onResizeHandler = handler
    }
  }
  return { FakeTerminal, fakeTerminalInstances: instances }
})

vi.mock('xterm', () => ({ Terminal: FakeTerminal }))

// The panel fits itself in a rAF callback; jsdom has no reliable one, so stub
// it with an immediate-callback stand-in before any render.
beforeAll(() => {
  globalThis.requestAnimationFrame = ((callback: FrameRequestCallback): number => {
    callback(0)
    return 0
  }) as typeof requestAnimationFrame
  globalThis.cancelAnimationFrame = ((): void => {}) as typeof cancelAnimationFrame
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  fakeTerminalInstances.length = 0
})

const t = makeTranslate(zh, {})

function fakeApi(): {
  api: TerminalApiFace
  calls: {
    list: ReturnType<typeof vi.fn>
    open: ReturnType<typeof vi.fn>
    readRaw: ReturnType<typeof vi.fn>
    write: ReturnType<typeof vi.fn>
    resize: ReturnType<typeof vi.fn>
    close: ReturnType<typeof vi.fn>
  }
  seedRaw(text: string): void
} {
  const terminals: Array<{ sessionId: string; type: string; name?: string; status: { kind: 'running' } }> = []
  let raw = ''
  const calls = {
    list: vi.fn(async () => ({
      result: { ok: true as const, value: { items: [...terminals] } },
    })),
    open: vi.fn(async (payload: { name?: string; type: string }) => {
      const record = { sessionId: 'pty-1', type: payload.type, ...payload.name !== undefined ? { name: payload.name } : {}, status: { kind: 'running' as const } }
      terminals.push(record)
      return { result: { ok: true as const, value: { ...record, motd: 'ready\n' } } }
    }),
    readRaw: vi.fn(async (payload: { offset: number }) => {
      const offset = Math.min(payload.offset, raw.length)
      return {
        result: {
          ok: true as const,
          value: { text: raw.slice(offset), next: raw.length, truncated: false },
        },
      }
    }),
    write: vi.fn(async () => ({
      result: { ok: true as const, value: { delivered: true as const } },
    })),
    resize: vi.fn(async (payload: { rows: number; cols: number }) => ({
      result: { ok: true as const, value: { rows: payload.rows, cols: payload.cols } },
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
    readRaw: calls.readRaw,
    write: calls.write,
    resize: calls.resize,
    close: calls.close,
  }
  return { api, calls, seedRaw: (text: string) => { raw += text } }
}

const props = (api: TerminalApiFace): TerminalViewInjected & { t: typeof t } => ({
  api,
  sessionId: 's-1' as SessionId,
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

  it('forwards every keystroke to the PTY immediately (VS Code style)', async () => {
    const { api, calls } = fakeApi()
    const view = render(<TerminalPanel {...props(api)} />)
    fireEvent.click(view.getByText('打开终端'))
    await waitFor(() => { expect(fakeTerminalInstances.length).toBeGreaterThan(0) })
    const term = fakeTerminalInstances[0]
    term?.onDataHandler?.('ls -la')
    term?.onDataHandler?.('\r')
    await waitFor(() => {
      expect(calls.write).toHaveBeenCalledWith(
        { sessionId: 's-1' as SessionId, terminalId: 'pty-1', text: 'ls -la' },
      )
      expect(calls.write).toHaveBeenCalledWith(
        { sessionId: 's-1' as SessionId, terminalId: 'pty-1', text: '\r' },
      )
    })
  })

  it('polls the raw tail and writes escape-sequence output into xterm', async () => {
    vi.useFakeTimers()
    const { api, calls, seedRaw } = fakeApi()
    seedRaw('\x1b[32mhello\x1b[0m\n')
    const view = render(<TerminalPanel {...props(api)} />)
    fireEvent.click(view.getByText('打开终端'))
    await vi.advanceTimersByTimeAsync(400)
    expect(calls.readRaw).toHaveBeenCalledWith(
      { sessionId: 's-1' as SessionId, terminalId: 'pty-1', offset: 0 },
    )
    const term = fakeTerminalInstances[0]
    expect(term?.write).toHaveBeenCalledWith('\x1b[32mhello\x1b[0m\n')
  })

  it('redraws from scratch when the raw tail pruned unrendered bytes', async () => {
    vi.useFakeTimers()
    const { api, calls } = fakeApi()
    calls.readRaw.mockImplementation(async (payload: { offset: number }) => ({
      result: {
        ok: true as const,
        value: { text: 'restart', next: 7, truncated: payload.offset !== 0 },
      },
    }))
    const view = render(<TerminalPanel {...props(api)} />)
    fireEvent.click(view.getByText('打开终端'))
    await vi.advanceTimersByTimeAsync(400)
    const term = fakeTerminalInstances[0]
    expect(term?.clear).toHaveBeenCalled()
    expect(term?.write).toHaveBeenCalledWith('\x1b[2J\x1b[H')
    expect(term?.write).toHaveBeenCalledWith('restart')
  })

  it('pushes the PTY viewport on xterm resize', async () => {
    const { api, calls } = fakeApi()
    const view = render(<TerminalPanel {...props(api)} />)
    fireEvent.click(view.getByText('打开终端'))
    await waitFor(() => { expect(fakeTerminalInstances.length).toBeGreaterThan(0) })
    fakeTerminalInstances[0]?.onResizeHandler?.({ cols: 120, rows: 40 })
    await waitFor(() => {
      expect(calls.resize).toHaveBeenCalledWith(
        { sessionId: 's-1' as SessionId, terminalId: 'pty-1', rows: 40, cols: 120 },
      )
    })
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
})
