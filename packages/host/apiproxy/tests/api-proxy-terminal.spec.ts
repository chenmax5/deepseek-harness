/**
 * api-proxy terminal domain: the UI-facing PTY surface maps the wire payloads
 * onto the optional terminals service with the session's live agent as owner,
 * answering terminal-unavailable when the service is absent.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createApiProxy } from '../src/api-proxy.ts'
import { TerminalSessionId } from '@deepseek-ai/dsh-terminal'
import { Inbox } from '@deepseek-ai/dsh-agent'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { Session } from '@deepseek-ai/dsh-session'
import { AgentRegistry } from '@deepseek-ai/dsh-agent'
import UserQuestionService from '@deepseek-ai/dsh-user-questions'

const SESSION = 's-1' as never

/** A minimal live-agent stub (mirrors api-proxy-workspace's). */
function stubAgent(session: Session): Agent {
  return {
    id: session.id,
    options: {},
    session,
    inbox: new Inbox(session, { inserted: () => {}, discarded: () => {}, claimed: () => {} }),
    status: 'idle',
    ctx: new Context(),
    send: () => {},
    followup: () => {},
    steer: () => ({ outcome: Promise.resolve({ status: 'rejected' as const }) }),
    inject: () => {},
    cancel() {},
    runMaintenance: job => job(new AbortController().signal),
    whenIdle: () => Promise.resolve(),
  }
}

function okValue<T>(response: { result: { ok: boolean; value?: T; error?: { code: string } } }): T {
  if (!response.result.ok) throw new Error(`expected ok, got ${response.result.error?.code ?? 'error'}`)
  return response.result.value as T
}

/** A minimal terminals service double recording every call. */
function fakeTerminals() {
  const calls: string[] = []
  return {
    calls,
    service: {
      async spawn(_owner: Agent, request: { type: string; name?: string; cwd?: string }, _signal?: AbortSignal) {
        calls.push(`spawn:${request.type}:${request.name ?? ''}`)
        return {
          sessionId: TerminalSessionId('pty-1'),
          type: request.type,
          status: { kind: 'running' as const },
          motd: 'ready\n',
        }
      },
      read(_owner: Agent, id: string, _request: { offset?: number; count?: number }) {
        calls.push(`read:${id}`)
        return { text: 'hi\n', totalLines: 1, lineBegin: 0, lineEnd: 1, truncated: false }
      },
      readRaw(_owner: Agent, id: string, _request: { offset: number }) {
        calls.push(`readRaw:${id}`)
        return { text: 'raw\n', next: 4, truncated: false }
      },
      async write(_owner: Agent, id: string, text: string) {
        calls.push(`write:${id}:${text}`)
      },
      async resize(_owner: Agent, id: string, rows: number, cols: number) {
        calls.push(`resize:${id}:${rows}x${cols}`)
      },
      startSend(_owner: Agent, id: string, request: { text: string; submit?: boolean; signal?: AbortSignal }) {
        calls.push(`send:${id}:${request.text}`)
        return {
          done: Promise.resolve({
            viewport: 'done',
            waitReason: 'stdin_read' as const,
            sessionStatus: { kind: 'running' as const },
            truncated: false,
          }),
          readOutput: () => ({ delta: '', truncated: false }),
          cancel: () => true,
        }
      },
      signal(_owner: Agent, id: string, signal: string) {
        calls.push(`signal:${id}:${signal}`)
        return Promise.resolve({ delivered: true as const, targetPgid: 1 })
      },
      kill(_owner: Agent, id: string) {
        calls.push(`kill:${id}`)
        return Promise.resolve(true)
      },
      list(_owner: Agent) {
        calls.push('list')
        return [{ sessionId: TerminalSessionId('pty-1'), type: 'shell', status: { kind: 'running' as const } }]
      },
    },
  }
}

async function harness(terminals: unknown) {
  const ctx = new Context()
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(UserQuestionService)
  // The terminal methods never read the session log; a minimal shape satisfies
  // the Inbox constructor's seed scan.
  const session = { id: SESSION, events: [], header: { seedLength: 0 } } as unknown as Session
  const agent = stubAgent(session)
  ctx.agents.register(agent)
  if (terminals !== undefined) ctx.provide('terminals', terminals as never)
  return createApiProxy(ctx, { defaultModelSelection: () => ({ provider: 'p', model: 'm' }), cwd: '/tmp' })
}

const request = (payload: object) => ({ rpcId: 'r1' as never, payload }) as never

describe('terminal domain', () => {
  it('opens a terminal with the session agent as owner', async () => {
    const { service, calls } = fakeTerminals()
    const api = await harness(service)
    const response = await api.terminal.open(request({ sessionId: SESSION, type: 'shell', name: 'ui-1' }), new AbortController().signal)
    const value = okValue(response)
    expect(value.sessionId).toBe('pty-1')
    expect(value.motd).toBe('ready\n')
    expect(calls).toEqual(['spawn:shell:ui-1'])
  })

  it('answers terminal-unavailable when no terminals service is mounted', async () => {
    const api = await harness(undefined)
    const response = await api.terminal.open(request({ sessionId: SESSION, type: 'shell' }), new AbortController().signal)
    expect(response.result.ok).toBe(false)
    if (!response.result.ok) expect(response.result.error.code).toBe('terminal-unavailable')
  })

  it('answers session-not-found for a missing live agent', async () => {
    const { service } = fakeTerminals()
    const api = await harness(service)
    const response = await api.terminal.list(request({ sessionId: 's-9' as never }), new AbortController().signal)
    expect(response.result.ok).toBe(false)
    if (!response.result.ok) expect(response.result.error.code).toBe('session-not-found')
  })

  it('maps read/send/signal/close/list onto the service', async () => {
    const { service, calls } = fakeTerminals()
    const api = await harness(service)
    const read = await api.terminal.read(request({ sessionId: SESSION, terminalId: 'pty-1', count: 10 }), new AbortController().signal)
    expect(okValue(read)).toMatchObject({ text: 'hi\n', totalLines: 1 })
    const send = await api.terminal.send(request({ sessionId: SESSION, terminalId: 'pty-1', text: 'ls', submit: true }), new AbortController().signal)
    expect(okValue(send)).toMatchObject({ waitReason: 'stdin_read', viewport: 'done' })
    const signal = await api.terminal.signal(request({ sessionId: SESSION, terminalId: 'pty-1', signal: 'SIGINT' }), new AbortController().signal)
    expect(okValue(signal)).toEqual({ delivered: true, targetPgid: 1 })
    const close = await api.terminal.close(request({ sessionId: SESSION, terminalId: 'pty-1' }), new AbortController().signal)
    expect(okValue(close)).toEqual({ sessionId: 'pty-1', outcome: 'closed' })
    const list = await api.terminal.list(request({ sessionId: SESSION }), new AbortController().signal)
    expect(okValue(list)).toEqual({ items: [{ sessionId: 'pty-1', type: 'shell', status: { kind: 'running' } }] })
    expect(calls).toEqual(['read:pty-1', 'send:pty-1:ls', 'signal:pty-1:SIGINT', 'kill:pty-1', 'list'])
  })

  it('maps readRaw/write/resize onto the service', async () => {
    const { service, calls } = fakeTerminals()
    const api = await harness(service)
    const raw = await api.terminal.readRaw(request({ sessionId: SESSION, terminalId: 'pty-1', offset: 0 }), new AbortController().signal)
    expect(okValue(raw)).toEqual({ text: 'raw\n', next: 4, truncated: false })
    const write = await api.terminal.write(request({ sessionId: SESSION, terminalId: 'pty-1', text: 'ls\r' }), new AbortController().signal)
    expect(okValue(write)).toEqual({ delivered: true })
    const resize = await api.terminal.resize(request({ sessionId: SESSION, terminalId: 'pty-1', rows: 24, cols: 100 }), new AbortController().signal)
    expect(okValue(resize)).toEqual({ rows: 24, cols: 100 })
    expect(calls).toEqual(['readRaw:pty-1', 'write:pty-1:ls\r', 'resize:pty-1:24x100'])
  })
})
