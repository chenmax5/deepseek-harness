/**
 * ui-codebase browser half: source registration against the real
 * InputTriggerService, then the source behavior contract driven directly on
 * the captured source with real ClientSessionContext projections — host.search
 * candidates over the session-list cwd canon, pick → reference-chip insert,
 * the `<file>rel/path</file>` codec, and lexicon invalidation on session-list
 * change.
 */
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import { stubSettingsScope } from '@deepseek-ai/dsh-client-test-runtime'
import { SlotRegistry, type SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import type { ClientSessionContext, InputTriggerSource } from '@deepseek-ai/dsh-client-ui-input-trigger/client'
import { apply as applyLocale, inject as localeInject } from '@deepseek-ai/dsh-client-locale/client'
import { apply, inject } from '../src/client/index.ts'

const sid = (id: string): SessionId => id as SessionId

/** Fake sessions face: the list snapshot carrying the cwd canon. */
function sessionsWith(cwdBySession: Record<string, string | undefined>) {
  const byId: Record<string, { cwd?: string; blank: boolean; updatedAt: number }> = {}
  for (const [id, cwd] of Object.entries(cwdBySession)) {
    byId[id] = { blank: false, updatedAt: 0, ...cwd !== undefined ? { cwd } : {} }
  }
  const snapshot = { ids: Object.keys(byId), byId, current: undefined } as never
  const subs = new Set<() => void>()
  return {
    list: {
      getSnapshot: () => snapshot,
      subscribe: (fn: () => void) => { subs.add(fn); return () => { subs.delete(fn) } },
    },
    notify: () => { for (const fn of [...subs]) fn() },
  }
}

/** Fake host.search api face recording every call. */
interface SearchCall {
  root: string
  query: string
  limit?: number
  signal?: AbortSignal
}

function apiWith(onSearch: (call: SearchCall) => { ok: true; value: { items: { path: string; name: string; type: 'file' | 'directory'; relative: string }[]; truncated: boolean } } | { ok: false; error: { message: string } }) {
  const calls: SearchCall[] = []
  return {
    calls,
    api: {
      host: {
        search: (payload: { root: string; query: string; limit?: number }, signal?: AbortSignal) => {
          const call: SearchCall = { root: payload.root, query: payload.query }
          if (payload.limit !== undefined) call.limit = payload.limit
          if (signal !== undefined) call.signal = signal
          calls.push(call)
          const outcome = onSearch(call)
          return Promise.resolve({ result: outcome })
        },
      },
    },
  }
}

const FILES = [
  { path: '/f/ws/src/main.ts', name: 'main.ts', type: 'file' as const, relative: 'src/main.ts' },
  { path: '/f/ws/src/util/parse.ts', name: 'parse.ts', type: 'file' as const, relative: 'src/util/parse.ts' },
  { path: '/f/ws/src', name: 'src', type: 'directory' as const, relative: 'src' },
  { path: '/f/ws/README.md', name: 'README.md', type: 'file' as const, relative: 'README.md' },
]

/** Boot the plugin over fake sessions/api faces; returns the captured source. */
async function bench(cwdBySession: Record<string, string | undefined>): Promise<{
  source: InputTriggerSource
  api: ReturnType<typeof apiWith>
  sessions: ReturnType<typeof sessionsWith>
  ctx: Context
}> {
  const ctx = new Context()
  let captured: InputTriggerSource | undefined
  const sessions = sessionsWith(cwdBySession)
  const api = apiWith(() => ({ ok: true as const, value: { items: FILES, truncated: false } }))
  ctx.provide('inputTriggers', { registerSource: (src: InputTriggerSource) => { captured = src; return () => {} } })
  ctx.provide('sessions', sessions)
  ctx.provide('connection', { api: api.api } as never)
  // The locale plugin loads only once its own inject resolves (slots +
  // connection + remote + settingsScope), so mount the same faces ui-subagent
  // drives before loading it.
  await ctx.plugin(SlotRegistry).await()
  ctx.provide('remote', { $on: () => () => {} } as never)
  ctx.provide('settingsScope', { bind: () => stubSettingsScope().scope } as never)
  await ctx.plugin({ inject: localeInject, apply: applyLocale }).await()
  await ctx.plugin({ inject: [...inject], apply }).await()
  return { source: captured!, api, sessions, ctx }
}

const proj = (id: string): ClientSessionContext => ({ sessionId: sid(id) })

const req = (query: string) =>
  ({ query, position: 'inline' as const, signal: new AbortController().signal })

/**
 * Mount the locale plugin (its own inject needs slots + connection + remote +
 * settingsScope). The caller provides `connection` first — the locale plugin
 * needs the service, and the codebase source reads `api.host.search` off it.
 */
async function mountLocale(ctx: Context): Promise<void> {
  await ctx.plugin(SlotRegistry).await()
  ctx.provide('remote', { $on: () => () => {} } as never)
  ctx.provide('settingsScope', { bind: () => stubSettingsScope().scope } as never)
  await ctx.plugin({ inject: localeInject, apply: applyLocale }).await()
}

describe('apply', () => {
  it('declares the inputTriggers/sessions/locale dependencies', () => {
    expect(inject).toEqual(['inputTriggers', 'sessions', 'locale'])
  })

  it('registers the @ codebase source with the group label seat', async () => {
    const ctx = new Context()
    let captured: InputTriggerSource | undefined
    ctx.provide('inputTriggers', { registerSource: (src: InputTriggerSource) => { captured = src; return () => {} } })
    ctx.provide('sessions', sessionsWith({}))
    ctx.provide('connection', { api: { host: { search: () => Promise.resolve({ result: { ok: true, value: { items: [], truncated: false } } }) } } } as never)
    await mountLocale(ctx)
    await ctx.plugin({ inject: [...inject], apply }).await()
    expect(captured?.trigger).toBe('@')
    expect(captured?.name).toBe('codebase')
  })
})

describe('codebase source contract', () => {
  it('fetches candidates from host.search over the session cwd', async () => {
    const { source, api } = await bench({ [sid('s1')]: '/f/ws' })
    const candidates = await source.candidates(proj('s1'), req('main'))
    expect(api.calls.map(call => ({ root: call.root, query: call.query, limit: call.limit }))).toEqual([
      { root: '/f/ws', query: 'main', limit: 25 },
    ])
    expect(api.calls[0]?.signal).toBeInstanceOf(AbortSignal)
    expect(candidates.map(candidate => candidate.name)).toEqual(FILES.map(file => file.relative))
    // Files and directories carry their kind description.
    expect(candidates[0]?.description).toBe('文件')
    expect(candidates[2]?.description).toBe('目录')
  })

  it('answers no candidates when the session has no cwd or the api is absent', async () => {
    const { source } = await bench({ [sid('s1')]: undefined })
    const noCwd = await source.candidates(proj('s1'), req('x'))
    expect(noCwd).toEqual([])
    const ctx = new Context()
    let captured: InputTriggerSource | undefined
    ctx.provide('inputTriggers', { registerSource: (src: InputTriggerSource) => { captured = src; return () => {} } })
    ctx.provide('sessions', sessionsWith({ [sid('s1')]: '/f/ws' }))
    // The locale plugin needs a connection service to load; the codebase
    // source degrades to no candidates when api.host.search is absent.
    ctx.provide('connection', { api: {} } as never)
    await mountLocale(ctx)
    await ctx.plugin({ inject: [...inject], apply }).await()
    expect(await captured?.candidates(proj('s1'), req('x'))).toEqual([])
  })

  it('drops candidates on a search failure', async () => {
    const ctx = new Context()
    let captured: InputTriggerSource | undefined
    ctx.provide('inputTriggers', { registerSource: (src: InputTriggerSource) => { captured = src; return () => {} } })
    ctx.provide('sessions', sessionsWith({ [sid('s1')]: '/f/ws' }))
    ctx.provide('connection', {
      api: { host: { search: () => Promise.resolve({ result: { ok: false, error: { message: 'search-unavailable' } } }) } },
    } as never)
    await mountLocale(ctx)
    await ctx.plugin({ inject: [...inject], apply }).await()
    expect(await captured?.candidates(proj('s1'), req('x'))).toEqual([])
  })

  it('inserts a reference chip whose codec serializes to the <file> tag', async () => {
    const { source } = await bench({ [sid('s1')]: '/f/ws' })
    const picked = source.onPick({
      candidate: { name: 'src/main.ts', description: '文件' },
      session: proj('s1'),
      position: 'inline',
      via: 'enter',
      span: { start: 0, end: 10, draftRev: 0 },
    })
    expect(picked).toEqual({
      insert: {
        source: 'codebase',
        ref: 'src/main.ts',
        label: 'src/main.ts',
        clipboardText: 'src/main.ts',
      },
    })
    expect(source.codec?.clipboardText('src/main.ts')).toBe('src/main.ts')
    await expect(source.codec?.serialize('src/main.ts', new AbortController().signal)).resolves.toBe('<file>src/main.ts</file>')
  })

  it('keeps the last-search roll as the synchronous lexicon and invalidates on list change', async () => {
    const { source, sessions } = await bench({ [sid('s1')]: '/f/ws' })
    expect(source.lexicon?.(proj('s1'))).toBeUndefined()
    await source.candidates(proj('s1'), req(''))
    expect(source.lexicon?.(proj('s1'))).toEqual(FILES.map(file => file.relative))
    const listener = vi.fn()
    const unsubscribe = source.subscribeLexicon?.(proj('s1'), listener)
    expect(unsubscribe).toBeDefined()
    sessions.notify()
    expect(listener).toHaveBeenCalledTimes(1)
    expect(source.lexicon?.(proj('s1'))).toBeUndefined()
    unsubscribe?.()
  })
})
