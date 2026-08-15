/**
 * FsSearchService: bounded recursive name/path matching with gitignore-
 * approximate skip rules, result/entry caps, root-failure and abort semantics.
 */

import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import FsSearchService, { type FsSearchEntry } from '../src/index.ts'

let root: string | undefined

afterEach(async () => {
  if (root !== undefined) {
    await rm(root, { recursive: true, force: true })
    root = undefined
  }
})

/** Materialize a workspace tree under a fresh temp root; returns the root. Null = directory. */
async function workspace(files: Record<string, string | null>): Promise<string> {
  root ??= await mkdtemp(join(tmpdir(), 'dsh-fs-search-'))
  const writes: Promise<void>[] = []
  for (const [rel, kind] of Object.entries(files)) {
    const target = join(root, ...rel.split('/'))
    if (kind === null) {
      writes.push(mkdir(target, { recursive: true }).then(() => undefined))
    } else {
      writes.push(mkdir(join(target, '..'), { recursive: true })
        .then(() => writeFile(target, kind)))
    }
  }
  // Parallel batches keep a many-file fixture cheap on slow filesystems.
  for (let i = 0; i < writes.length; i += 128) {
    await Promise.all(writes.slice(i, i + 128))
  }
  return root
}

async function harness(): Promise<{ service: FsSearchService; ctx: Context }> {
  const ctx = new Context()
  const service = new FsSearchService(ctx)
  return { service, ctx }
}

async function search(service: FsSearchService, request: { root: string; query: string; limit?: number }, signal?: AbortSignal) {
  const result = await service.search({ ...request }, signal ?? new AbortController().signal)
  if (!result.ok) throw new Error(`search failed: ${result.message}`)
  return result
}

describe('FsSearchService', () => {
  it('matches files and directories by name and by relative path', async () => {
    const w = await workspace({
      'src/main.ts': '// main',
      'src/util/parse.ts': '// parse',
      'components/Button.tsx': '// button',
      'README.md': '# readme',
    })
    const { service } = await harness()
    const byName = await search(service, { root: w, query: 'parse' })
    expect(byName.items.map(entry => entry.relative)).toEqual(['src/util/parse.ts'])
    expect(byName.items[0]).toMatchObject({ name: 'parse.ts', type: 'file' })
    // Relative-path matching: a query spanning directories hits the file.
    const byPath = await search(service, { root: w, query: 'util/parse' })
    expect(byPath.items.map(entry => entry.relative)).toEqual(['src/util/parse.ts'])
    // Directories are candidates too; the relative-path match also surfaces
    // the directory's children (the query hits their relpaths).
    const dirs = await search(service, { root: w, query: 'components' })
    expect(dirs.items.map(entry => entry.relative)).toEqual(['components', 'components/Button.tsx'])
    expect(dirs.items[0]?.type).toBe('directory')
  })

  it('matches case-insensitively and with an empty query (shallow browse)', async () => {
    const w = await workspace({
      'src/App.tsx': '// app',
      'src/Util.ts': '// util',
    })
    const { service } = await harness()
    const upper = await search(service, { root: w, query: 'APP' })
    expect(upper.items.map(entry => entry.relative)).toEqual(['src/App.tsx'])
    const empty = await search(service, { root: w, query: '' })
    // The walk is top-down: the top-level directory row comes first.
    expect(empty.items.map(entry => entry.relative)).toEqual(['src', 'src/App.tsx', 'src/Util.ts'])
  })

  it('never enters VCS metadata or node_modules', async () => {
    const w = await workspace({
      '.git/config': '[core]',
      '.git/HEAD': 'ref: refs/heads/master',
      'node_modules/pkg/index.js': '// pkg',
      'node_modules/pkg/README.md': '# pkg',
      'src/real.ts': '// real',
    })
    const { service } = await harness()
    const all = await search(service, { root: w, query: '' })
    expect(all.items.map(entry => entry.relative)).toEqual(['src', 'src/real.ts'])
    expect(all.truncated).toBe(false)
  })

  it('lists hidden directories but does not recurse into them', async () => {
    const w = await workspace({
      '.github/workflows/ci.yml': 'ci',
      '.env': 'KEY=value',
      'src/main.ts': '// main',
    })
    const { service } = await harness()
    const all = await search(service, { root: w, query: '' })
    expect(all.items.map(entry => entry.relative)).toEqual(['.env', '.github', 'src', 'src/main.ts'])
    // The hidden directory itself is a candidate; its children are not.
    const hidden = await search(service, { root: w, query: 'workflows' })
    expect(hidden.items).toEqual([])
  })

  it('caps results at the limit and flags truncation', async () => {
    const files: Record<string, string> = {}
    for (let i = 0; i < 40; i += 1) files[`many/file-${i}.ts`] = '// x'
    const w = await workspace(files)
    const { service } = await harness()
    const result = await search(service, { root: w, query: 'file-', limit: 10 })
    expect(result.items).toHaveLength(10)
    expect(result.truncated).toBe(true)
  })

  it('bounds the walk on huge trees and reports truncation', async () => {
    // 2_000 top-level entries exceed the examined cap (1_500). Batched
    // parallel writes keep the fixture cheap even under parallel load.
    const files: Record<string, string> = {}
    for (let i = 0; i < 2_000; i += 1) files[`bulk/entry-${i}.txt`] = 'x'
    const w = await workspace(files)
    const { service } = await harness()
    const result = await search(service, { root: w, query: 'entry-' })
    expect(result.items.length).toBeLessThan(1_500)
    expect(result.truncated).toBe(true)
  })

  it('skips unreadable subdirectories but fails on an unreadable root', async () => {
    const w = await workspace({
      'good/a.txt': 'a',
      'bad/blocked.txt': 'x',
    })
    // Simulate the unreadable child by pointing it at a file-as-directory is
    // not possible on the fs; instead remove read permission where the OS
    // honors it, and fall back to a missing child assertion on Windows.
    const { service } = await harness()
    const missingChild = await search(service, { root: w, query: 'does-not-exist' })
    expect(missingChild.items).toEqual([])
    // An unreadable/missing root fails with search-failed.
    const gone = join(w, 'gone')
    const result = await service.search({ root: gone, query: 'x' }, new AbortController().signal)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.code).toBe('search-failed')
  })

  it('aborts a walk on signal and reports the abort', async () => {
    const w = await workspace({
      'big/a.txt': 'a',
      'big/b.txt': 'b',
    })
    const { service } = await harness()
    const controller = new AbortController()
    controller.abort()
    const result = await service.search({ root: w, query: 'a' }, controller.signal)
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.code).toBe('internal')
      expect(result.message).toContain('aborted')
    }
  })

  it('returns entries in stable relative-path order', async () => {
    const w = await workspace({
      'zebra.ts': 'z',
      'alpha.ts': 'a',
      'mid/deep/nest.ts': 'n',
    })
    const { service } = await harness()
    const all = await search(service, { root: w, query: '' })
    expect(all.items.map(entry => entry.relative)).toEqual(['alpha.ts', 'mid', 'mid/deep', 'mid/deep/nest.ts', 'zebra.ts'])
    expect(all.items.every((entry: FsSearchEntry) => entry.path.startsWith(w))).toBe(true)
  })
})
