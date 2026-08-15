/**
 * FsFilesService: read/write/list over the filesystem seam, resolved against
 * the optional cwd; missing targets fail with file-not-found; aborts map.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { FileSystem, FsError, FsTarget, FsTargetKey, FsVersion } from '@deepseek-ai/dsh-fs'
import type { FsDirEntry, FsInfo, FsWriteIntent, FsWriteOutcome } from '@deepseek-ai/dsh-fs'
import FsFilesService, { type FsFileRequest } from '../src/index.ts'

const CWD = '/workspace'

/** One-directory in-memory provider: literal files map plus a dir tree. */
class FakeFs extends FileSystem {
  files = new Map<string, string>()
  dirs = new Map<string, string[]>()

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
    if (content !== undefined) return { version: FsVersion('v1'), type: 'file', size: content.length }
    if (this.dirs.has(String(target.targetKey))) return { version: FsVersion('v1'), type: 'directory' }
    return undefined
  }
  override async lstat(path: string): Promise<FsInfo | undefined> {
    return this.stat({ targetKey: FsTargetKey(path), displayPath: path })
  }
  override async readText(target: FsTarget, signal?: AbortSignal): Promise<string> {
    if (signal?.aborted === true) throw new FsError('aborted', 'FS_ABORTED')
    const content = this.files.get(String(target.targetKey))
    if (content === undefined) throw new FsError('not found', 'FS_NOT_FOUND')
    return content
  }
  override async readBytes(target: FsTarget): Promise<Uint8Array> {
    return new TextEncoder().encode(await this.readText(target))
  }
  override async listDir(target: FsTarget): Promise<FsDirEntry[]> {
    const children = this.dirs.get(String(target.targetKey))
    if (children === undefined) throw new FsError('not found', 'FS_NOT_FOUND')
    return children.map((name) => {
      const childKey = `${String(target.targetKey)}/${name}`
      const isDir = this.dirs.has(childKey)
      return {
        name,
        type: isDir ? 'directory' as const : 'file' as const,
        target: { targetKey: FsTargetKey(childKey), displayPath: childKey },
      }
    })
  }
  override async streamText(): Promise<AsyncIterable<string>> {
    return (async function* empty() { yield '' })()
  }
  override async writeText(
    target: FsTarget, content: string, intent: FsWriteIntent | undefined,
  ): Promise<FsWriteOutcome> {
    const key = String(target.targetKey)
    const previous = this.files.get(key)
    if (intent?.kind === 'createIfAbsent' && previous !== undefined) {
      throw new FsError('exists', 'FS_NOT_OBSERVED')
    }
    this.files.set(key, content)
    const dir = key.slice(0, key.lastIndexOf('/')) || '/'
    if (!this.dirs.has(dir)) this.dirs.set(dir, [])
    const children = this.dirs.get(dir) ?? []
    if (!children.includes(target.displayPath.slice(target.displayPath.lastIndexOf('/') + 1))) {
      this.dirs.set(dir, [...children, target.displayPath.slice(target.displayPath.lastIndexOf('/') + 1)])
    }
    return {
      operation: previous === undefined ? 'create' : 'update',
      version: FsVersion('v1'),
      before: previous ?? null,
      after: content,
    }
  }
  override async editText(): Promise<{ version: FsVersion; before: string; after: string }> {
    throw new Error('not used')
  }
}

function harness(): { service: FsFilesService; fs: FakeFs; ctx: Context } {
  const ctx = new Context()
  // The Service base registers ctx.fs at construction.
  const fs = new FakeFs(ctx)
  const service = new FsFilesService(ctx)
  return { service, fs, ctx }
}

const signal = new AbortController().signal
const request = (path: string, cwd?: string): FsFileRequest => (cwd === undefined ? { path } : { path, cwd })

describe('FsFilesService', () => {
  it('reads a file resolved against the cwd', async () => {
    const { service, fs } = harness()
    fs.files.set(`${CWD}/a.txt`, 'hello')
    const result = await service.read(request('a.txt', CWD), signal)
    expect(result).toEqual({ ok: true, path: `${CWD}/a.txt`, content: 'hello' })
  })

  it('fails with file-not-found for a missing target', async () => {
    const { service } = harness()
    const result = await service.read(request('nope.txt', CWD), signal)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.code).toBe('file-not-found')
  })

  it('writes a file and reports the display path', async () => {
    const { service, fs } = harness()
    const result = await service.write({ ...request('b.txt', CWD), content: 'new' }, signal)
    expect(result).toEqual({ ok: true, path: `${CWD}/b.txt` })
    expect(fs.files.get(`${CWD}/b.txt`)).toBe('new')
  })

  it('lists one level with file/directory rows and hidden flags', async () => {
    const { service, fs } = harness()
    fs.dirs.set(CWD, ['src', 'a.txt', '.env'])
    fs.files.set(`${CWD}/a.txt`, 'a')
    fs.dirs.set(`${CWD}/src`, [])
    const result = await service.list(request(CWD), signal)
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.entries.map(entry => entry.name).sort()).toEqual(['.env', 'a.txt', 'src'])
      expect(result.entries.find(entry => entry.name === 'src')).toMatchObject({ type: 'directory', hidden: false })
      expect(result.entries.find(entry => entry.name === '.env')).toMatchObject({ type: 'file', hidden: true })
    }
  })

  it('maps an abort to internal with an aborted message', async () => {
    const { service, fs } = harness()
    fs.files.set(`${CWD}/a.txt`, 'hello')
    const controller = new AbortController()
    controller.abort()
    const result = await service.read(request('a.txt', CWD), controller.signal)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.message).toContain('aborted')
  })
})
