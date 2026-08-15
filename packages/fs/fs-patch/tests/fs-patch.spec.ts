/**
 * fs-patch service: hunk revert/apply over the filesystem seam, resolved
 * against the session workspace cwd; drift fail-fast and created-file limits.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { SessionId } from '@deepseek-ai/dsh-session'
import { FileSystem, FsError, FsTarget, FsTargetKey, FsVersion } from '@deepseek-ai/dsh-fs'
import type { FsDirEntry, FsEditRequest, FsInfo, FsWriteIntent } from '@deepseek-ai/dsh-fs'
import FsPatchService from '../src/index.ts'
import type { FsPatchRequest } from '../src/index.ts'

const CWD = '/workspace'
const SESSION = SessionId('s-1')

/** One-target in-memory provider: literal edit (exactly-once), unconditional write. */
class FakeFs extends FileSystem {
  files = new Map<string, string>()

  override async resolve(path: string, opts?: { cwd?: string }): Promise<FsTarget> {
    const joined = path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path)
      ? path
      : `${opts?.cwd ?? CWD}/${path}`
    return { targetKey: FsTargetKey(joined), displayPath: joined }
  }
  override processPath(target: FsTarget): string { return String(target.targetKey) }
  override fileUrl(target: FsTarget): string { return `file://${target.targetKey}` }
  override contains(parent: FsTarget, child: FsTarget): boolean {
    return String(child.targetKey).startsWith(String(parent.targetKey))
  }
  override async stat(target: FsTarget): Promise<FsInfo | undefined> {
    const content = this.files.get(String(target.targetKey))
    if (content === undefined) return undefined
    return { version: FsVersion('v1'), type: 'file', size: content.length }
  }
  override async lstat(path: string): Promise<FsInfo | undefined> {
    const content = this.files.get(`key:${path}`)
    if (content === undefined) return undefined
    return { version: FsVersion('v1'), type: 'file', size: content.length }
  }
  override async readText(target: FsTarget): Promise<string> {
    return this.files.get(String(target.targetKey)) ?? ''
  }
  override async readBytes(target: FsTarget): Promise<Uint8Array> {
    return new TextEncoder().encode(await this.readText(target))
  }
  override async listDir(): Promise<FsDirEntry[]> {
    return []
  }
  override async streamText(): Promise<AsyncIterable<string>> {
    throw new Error('unused')
  }
  override async writeText(
    target: FsTarget,
    content: string,
    intent: FsWriteIntent | undefined,
  ): Promise<{ operation: 'create' | 'update'; version: FsVersion; before: string | null; after: string }> {
    const key = String(target.targetKey)
    const before = this.files.get(key) ?? null
    if (intent?.kind === 'createIfAbsent' && before !== null) throw new FsError('exists', 'FS_NOT_OBSERVED')
    if (intent?.kind === 'replaceIfVersion') throw new FsError('stale', 'FS_STALE_VERSION')
    this.files.set(key, content)
    return { operation: before === null ? 'create' : 'update', version: FsVersion('v2'), before, after: content }
  }
  override async editText(
    target: FsTarget,
    request: FsEditRequest,
  ): Promise<{ version: FsVersion; before: string; after: string }> {
    const key = String(target.targetKey)
    const before = this.files.get(key) ?? ''
    const count = before.split(request.oldString).length - 1
    if (count === 0) throw new FsError('not found', 'FS_EDIT_NOT_FOUND')
    if (!request.replaceAll && count !== 1) throw new FsError('ambiguous', 'FS_AMBIGUOUS_EDIT')
    const after = request.replaceAll
      ? before.split(request.oldString).join(request.newString)
      : before.replace(request.oldString, request.newString)
    this.files.set(key, after)
    return { version: FsVersion('v2'), before, after }
  }
}

/** A live-agent projection carrying the session header cwd. */
function fakeAgents(): { get: (id: unknown) => { session: { header: { cwd: string } } } | undefined } {
  return { get: id => (id === SESSION ? { session: { header: { cwd: CWD } } } : undefined) }
}

function harness(): { service: FsPatchService; fs: FakeFs } {
  const ctx = new Context()
  // Both Service bases register themselves (ctx.fs, ctx.fsPatch) at construction.
  const fs = new FakeFs(ctx)
  ctx.provide('agents', fakeAgents() as never)
  const service = new FsPatchService(ctx)
  return { service, fs }
}

function request(overrides: Partial<FsPatchRequest> = {}): FsPatchRequest {
  return {
    sessionId: SESSION,
    hunk: { path: 'a.txt', oldText: 'OLD', newText: 'NEW' },
    direction: 'revert',
    ...overrides,
  }
}

const signal = new AbortController().signal

describe('FsPatchService', () => {
  it('reverts an applied hunk back to oldText', async () => {
    const { service, fs } = harness()
    fs.files.set(`${CWD}/a.txt`, 'line1\nNEW\nline3')
    const result = await service.apply(request(), signal)
    expect(result).toEqual({ ok: true, path: `${CWD}/a.txt` })
    expect(fs.files.get(`${CWD}/a.txt`)).toBe('line1\nOLD\nline3')
  })

  it('refuses to revert when the file drifted from the applied change', async () => {
    const { service, fs } = harness()
    fs.files.set(`${CWD}/a.txt`, 'line1\nDIFFERENT\nline3')
    const result = await service.apply(request(), signal)
    expect(result).toEqual({
      ok: false,
      code: 'patch-conflict',
      message: expect.stringContaining('drifted') as string,
    })
    expect(fs.files.get(`${CWD}/a.txt`)).toBe('line1\nDIFFERENT\nline3')
  })

  it('refuses to revert a created-file hunk (oldText null)', async () => {
    const { service, fs } = harness()
    fs.files.set(`${CWD}/a.txt`, 'NEW')
    const result = await service.apply(request({ hunk: { path: 'a.txt', oldText: null, newText: 'NEW' } }), signal)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.code).toBe('patch-conflict')
    expect(fs.files.get(`${CWD}/a.txt`)).toBe('NEW')
  })

  it('applies a hunk forward when the baseline holds', async () => {
    const { service, fs } = harness()
    fs.files.set(`${CWD}/a.txt`, 'line1\nOLD\nline3')
    const result = await service.apply(request({ direction: 'apply' }), signal)
    expect(result).toEqual({ ok: true, path: `${CWD}/a.txt` })
    expect(fs.files.get(`${CWD}/a.txt`)).toBe('line1\nNEW\nline3')
  })

  it('creates the file for an apply hunk with null oldText', async () => {
    const { service, fs } = harness()
    const result = await service.apply(request({
      direction: 'apply',
      hunk: { path: 'new.txt', oldText: null, newText: 'fresh' },
    }), signal)
    expect(result.ok).toBe(true)
    expect(fs.files.get(`${CWD}/new.txt`)).toBe('fresh')
  })

  it('refuses to apply when the baseline is gone', async () => {
    const { service, fs } = harness()
    fs.files.set(`${CWD}/a.txt`, 'line1\nGONE\nline3')
    const result = await service.apply(request({ direction: 'apply' }), signal)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.code).toBe('patch-conflict')
  })

  it('reports session-not-found for an unknown session', async () => {
    const { service } = harness()
    const result = await service.apply(request({ sessionId: SessionId('s-9') }), signal)
    expect(result).toEqual({ ok: false, code: 'session-not-found', message: expect.any(String) as string })
  })

  it('maps provider failures to internal', async () => {
    const { service, fs } = harness()
    fs.files.set(`${CWD}/a.txt`, 'line1\nNEW\nline3\nNEW')
    const result = await service.apply(request(), signal)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.code).toBe('internal')
  })
})
