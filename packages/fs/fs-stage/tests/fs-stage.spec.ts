/**
 * fs-stage service: the session fold/writer for staged write mode and the
 * session-scoped stage store — stage/list/discard, TTL expiry reporting, and
 * agent-disposal abandonment.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { Session, SessionId } from '@deepseek-ai/dsh-session'
import FsStageService, { effectiveStagedWrites, setStagedWrites } from '../src/index.ts'

function session(id = 's-1'): Session {
  return Session.create(SessionId(id))
}

let ctx: Context | undefined

afterEach(async () => {
  await ctx?.fiber.dispose()
  ctx = undefined
})

function harness(ttlMs = 60_000, s?: Session): { service: FsStageService } {
  ctx = new Context()
  // The drop report resolves the live session through the agents registry;
  // provide a fake store so a staged hunk's session can receive the event.
  ctx.provide('agents', {
    get: (id: unknown) => (s !== undefined && id === s.id ? { session: s } : undefined),
  } as never)
  const service = new FsStageService(ctx, { ttlMs })
  return { service }
}

describe('tools/staged-writes session fold', () => {
  it('effectiveStagedWrites is undefined without a switch event', () => {
    const s = session()
    expect(effectiveStagedWrites(s.events)).toBeUndefined()
  })

  it('setStagedWrites appends exactly one event per switch and the fold reads the last', () => {
    const s = session()
    setStagedWrites(s, true)
    setStagedWrites(s, false)
    setStagedWrites(s, true)
    expect(s.events.filter(event => event.type === 'tools/staged-writes')).toHaveLength(3)
    expect(effectiveStagedWrites(s.events)).toBe(true)
  })

  it('the fold survives other event types in the log', () => {
    const s = session()
    s.append('turn/start', { turn: 1 })
    setStagedWrites(s, true)
    s.append('sandbox/mode', { mode: 'workspace-write' })
    s.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
    expect(effectiveStagedWrites(s.events)).toBe(true)
  })
})

describe('FsStageService', () => {
  it('stages one hunk per path and lists it back', async () => {
    const { service } = harness()
    const id = SessionId('s-1')
    await service.stage({ sessionId: id, hunk: { path: 'a.txt', oldText: 'old', newText: 'new' } })
    await service.stage({ sessionId: id, hunk: { path: 'b.txt', oldText: null, newText: 'fresh' } })
    const list = await service.list(id)
    expect(list).toEqual([
      { path: 'a.txt', oldText: 'old', newText: 'new' },
      { path: 'b.txt', oldText: null, newText: 'fresh' },
    ])
  })

  it('replaces a prior hunk for the same path', async () => {
    const { service } = harness()
    const id = SessionId('s-1')
    await service.stage({ sessionId: id, hunk: { path: 'a.txt', oldText: 'v1', newText: 'x' } })
    await service.stage({ sessionId: id, hunk: { path: 'a.txt', oldText: 'v1', newText: 'y' } })
    expect(await service.list(id)).toEqual([{ path: 'a.txt', oldText: 'v1', newText: 'y' }])
  })

  it('keeps sessions isolated', async () => {
    const { service } = harness()
    await service.stage({ sessionId: SessionId('s-1'), hunk: { path: 'a.txt', oldText: null, newText: 'x' } })
    expect(await service.list(SessionId('s-2'))).toEqual([])
  })

  it('discard removes one hunk by path', async () => {
    const { service } = harness()
    const id = SessionId('s-1')
    await service.stage({ sessionId: id, hunk: { path: 'a.txt', oldText: 'old', newText: 'new' } })
    await service.discard(id, 'a.txt')
    expect(await service.list(id)).toEqual([])
  })

  it('discard without a path clears the whole session', async () => {
    const { service } = harness()
    const id = SessionId('s-1')
    await service.stage({ sessionId: id, hunk: { path: 'a.txt', oldText: null, newText: 'x' } })
    await service.discard(id)
    expect(await service.list(id)).toEqual([])
  })

  it('dropped reports and clears remaining hunks', async () => {
    const { service } = harness()
    const id = SessionId('s-1')
    await service.stage({ sessionId: id, hunk: { path: 'a.txt', oldText: null, newText: 'x' } })
    const dropped = await service.dropped(id)
    expect(dropped).toEqual([{ path: 'a.txt', oldText: null, newText: 'x' }])
    expect(await service.list(id)).toEqual([])
  })

  it('expires hunks past the TTL and reports them dropped on the session log', async () => {
    const s = session('s-1')
    const { service } = harness(1, s)
    // Simulate an old stagedAt by staging under a short TTL then waiting past it.
    await service.stage({ sessionId: s.id, hunk: { path: 'a.txt', oldText: null, newText: 'x' } })
    await new Promise(resolve => setTimeout(resolve, 10))
    const list = await service.list(s.id)
    expect(list).toEqual([])
    const dropped = s.events.filter(event => event.type === 'fs-stage/dropped')
    expect(dropped).toHaveLength(1)
    expect(dropped[0]).toMatchObject({ data: { paths: ['a.txt'] } })
  })

  it('rejects a non-positive ttlMs at construction', () => {
    expect(() => new FsStageService(new Context(), { ttlMs: 0 })).toThrow('positive safe integer')
  })

  it('boots without a config block and applies the default TTL', async () => {
    ctx = new Context()
    await ctx.plugin(FsStageService)
    const service = ctx.get('fsStage')
    expect(service.config.ttlMs).toBe(60 * 60 * 1000)
  })
})
