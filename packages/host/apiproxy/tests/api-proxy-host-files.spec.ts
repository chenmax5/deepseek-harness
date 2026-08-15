/**
 * api-proxy host file-content domain: host.readFile/writeFile/listFiles map
 * the wire payloads onto the optional fsFiles service, answering
 * file-unavailable when the profile mounts none and mapping the service's
 * structured failures to their wire codes.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import UserQuestionService from '@deepseek-ai/dsh-user-questions'
import { createApiProxy } from '../src/api-proxy.ts'

const PATH = '/f/ws/a.txt'

/** A minimal fsFiles service double recording every call. */
function fakeFsFiles() {
  const calls: { method: string; payload: unknown }[] = []
  return {
    calls,
    service: {
      async read(payload: unknown) {
        calls.push({ method: 'read', payload })
        return { ok: true as const, path: PATH, content: 'hello' }
      },
      async write(payload: unknown) {
        calls.push({ method: 'write', payload })
        return { ok: true as const, path: PATH }
      },
      async list(payload: unknown) {
        calls.push({ method: 'list', payload })
        return {
          ok: true as const,
          path: '/f/ws',
          entries: [{ name: 'a.txt', path: PATH, type: 'file' as const, hidden: false }],
          truncated: false,
        }
      },
    },
  }
}

async function harness(fsFiles: unknown) {
  const ctx = new Context()
  await ctx.plugin(UserQuestionService)
  if (fsFiles !== undefined) ctx.provide('fsFiles', fsFiles as never)
  return createApiProxy(ctx, { defaultModelSelection: () => ({ provider: 'p', model: 'm' }), cwd: '/tmp' })
}

const request = (payload: object) => ({ rpcId: 'r1' as never, payload }) as never

function okValue<T>(response: { result: { ok: boolean; value?: T; error?: { code: string } } }): T {
  if (!response.result.ok) throw new Error(`expected ok, got ${response.result.error?.code ?? 'error'}`)
  return response.result.value as T
}

describe('host file-content domain', () => {
  it('maps readFile onto the fsFiles service', async () => {
    const { service, calls } = fakeFsFiles()
    const api = await harness(service)
    const response = await api.host.readFile(request({ path: 'a.txt', cwd: '/f/ws' }), new AbortController().signal)
    expect(okValue(response)).toEqual({ path: PATH, content: 'hello' })
    expect(calls).toEqual([{ method: 'read', payload: { path: 'a.txt', cwd: '/f/ws' } }])
  })

  it('maps writeFile onto the fsFiles service', async () => {
    const { service, calls } = fakeFsFiles()
    const api = await harness(service)
    const response = await api.host.writeFile(request({ path: 'a.txt', cwd: '/f/ws', content: 'new' }), new AbortController().signal)
    expect(okValue(response)).toEqual({ path: PATH })
    expect(calls).toEqual([{ method: 'write', payload: { path: 'a.txt', cwd: '/f/ws', content: 'new' } }])
  })

  it('maps listFiles onto the fsFiles service', async () => {
    const { service, calls } = fakeFsFiles()
    const api = await harness(service)
    const response = await api.host.listFiles(request({ path: '/f/ws' }), new AbortController().signal)
    expect(okValue(response)).toEqual({
      path: '/f/ws',
      entries: [{ name: 'a.txt', path: PATH, type: 'file', hidden: false }],
      truncated: false,
    })
    expect(calls).toEqual([{ method: 'list', payload: { path: '/f/ws' } }])
  })

  it('answers file-unavailable when no fsFiles service is mounted', async () => {
    const api = await harness(undefined)
    for (const method of ['readFile', 'writeFile', 'listFiles'] as const) {
      const response = await api.host[method](request({ path: 'a.txt' }), new AbortController().signal)
      expect(response.result.ok).toBe(false)
      if (!response.result.ok) {
        expect(response.result.error.code).toBe('file-unavailable')
        expect(response.result.error.details).toEqual({ path: 'a.txt' })
      }
    }
  })

  it('maps a file-not-found failure to its wire code', async () => {
    const api = await harness({
      read: () => Promise.resolve({ ok: false as const, code: 'file-not-found', message: 'missing' }),
      write: () => Promise.resolve({ ok: true as const, path: PATH }),
      list: () => Promise.resolve({ ok: false as const, code: 'file-not-found', message: 'missing' }),
    })
    const response = await api.host.readFile(request({ path: 'nope.txt' }), new AbortController().signal)
    expect(response.result.ok).toBe(false)
    if (!response.result.ok) {
      expect(response.result.error.code).toBe('file-not-found')
      expect(response.result.error.details).toEqual({ path: 'nope.txt' })
    }
  })
})
