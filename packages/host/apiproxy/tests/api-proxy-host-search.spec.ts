/**
 * api-proxy host.search domain: the workspace search maps the wire payload
 * onto the optional fsSearch service, answering search-unavailable when the
 * profile mounts none and mapping the service's structured failure to its
 * wire code.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import UserQuestionService from '@deepseek-ai/dsh-user-questions'
import { createApiProxy } from '../src/api-proxy.ts'

const ROOT = '/f/ws'

/** A minimal fsSearch service double recording every call. */
function fakeSearch() {
  const calls: { root: string; query: string; limit?: number }[] = []
  return {
    calls,
    service: {
      async search(request: { root: string; query: string; limit?: number }) {
        calls.push(request)
        return {
          ok: true as const,
          items: [
            { path: `${ROOT}/src/main.ts`, name: 'main.ts', type: 'file' as const, relative: 'src/main.ts' },
            { path: `${ROOT}/src`, name: 'src', type: 'directory' as const, relative: 'src' },
          ],
          truncated: false,
        }
      },
    },
  }
}

async function harness(search: unknown) {
  const ctx = new Context()
  await ctx.plugin(UserQuestionService)
  if (search !== undefined) ctx.provide('fsSearch', search as never)
  return createApiProxy(ctx, { defaultModelSelection: () => ({ provider: 'p', model: 'm' }), cwd: '/tmp' })
}

const request = (payload: object) => ({ rpcId: 'r1' as never, payload }) as never

function okValue<T>(response: { result: { ok: boolean; value?: T; error?: { code: string } } }): T {
  if (!response.result.ok) throw new Error(`expected ok, got ${response.result.error?.code ?? 'error'}`)
  return response.result.value as T
}

describe('host.search domain', () => {
  it('maps the wire payload onto the fsSearch service', async () => {
    const { service, calls } = fakeSearch()
    const api = await harness(service)
    const response = await api.host.search(request({ root: ROOT, query: 'main', limit: 10 }), new AbortController().signal)
    const value = okValue(response)
    expect(value.items.map(item => item.relative)).toEqual(['src/main.ts', 'src'])
    expect(value.truncated).toBe(false)
    expect(calls).toEqual([{ root: ROOT, query: 'main', limit: 10 }])
  })

  it('answers search-unavailable when no fsSearch service is mounted', async () => {
    const api = await harness(undefined)
    const response = await api.host.search(request({ root: ROOT, query: 'x' }), new AbortController().signal)
    expect(response.result.ok).toBe(false)
    if (!response.result.ok) {
      expect(response.result.error.code).toBe('search-unavailable')
      expect(response.result.error.details).toEqual({ root: ROOT })
    }
  })

  it('maps a search failure to its wire code', async () => {
    const api = await harness({
      search: () => Promise.resolve({ ok: false as const, code: 'search-failed', message: 'cannot read root' }),
    })
    const response = await api.host.search(request({ root: ROOT, query: 'x' }), new AbortController().signal)
    expect(response.result.ok).toBe(false)
    if (!response.result.ok) {
      expect(response.result.error.code).toBe('search-failed')
      expect(response.result.error.details).toEqual({ root: ROOT })
    }
  })

  it('passes the caller signal to the service', async () => {
    let received: AbortSignal | undefined
    const api = await harness({
      search(_request: unknown, signal: AbortSignal) {
        received = signal
        return Promise.resolve({ ok: true as const, items: [], truncated: false })
      },
    })
    const controller = new AbortController()
    await api.host.search(request({ root: ROOT, query: '' }), controller.signal)
    expect(received).toBe(controller.signal)
  })
})
