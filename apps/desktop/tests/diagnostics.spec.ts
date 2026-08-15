/**
 * Diagnostic bundle: collects session logs, settings, shell logs, and crash
 * dumps into a zip, with credentials reduced to a presence summary (values
 * never exported).
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import yauzl from 'yauzl'
import { collectDiagnosticBundle } from '../src/main/diagnostics.ts'

/** Open a zip with auto-entry mode. */
function openZip(path: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(path, { lazyEntries: false }, (error, zipfile) => {
      if (error !== null) reject(error)
      else resolve(zipfile)
    })
  })
}

/** Read the zip's entry names (auto-entry mode). */
async function zipEntries(path: string): Promise<string[]> {
  const zipfile = await openZip(path)
  const entries: string[] = []
  zipfile.on('entry', (entry: yauzl.Entry) => { entries.push(entry.fileName) })
  await new Promise<void>((resolve, reject) => {
    zipfile.on('end', resolve)
    zipfile.on('error', reject)
  })
  return entries
}

let root: string | undefined

afterEach(() => {
  if (root !== undefined) {
    rmSync(root, { recursive: true, force: true })
    root = undefined
  }
})

function home(): string {
  root ??= mkdtempSync(join(tmpdir(), 'dsh-desktop-diag-'))
  return root
}

describe('collectDiagnosticBundle', () => {
  it('zips sessions, settings, logs, and crashes with a redacted credentials summary', async () => {
    const dir = home()
    mkdirSync(join(dir, 'sessions', 's-1'), { recursive: true })
    writeFileSync(join(dir, 'sessions', 's-1', 'events.jsonl'), '[]')
    writeFileSync(join(dir, 'settings.yaml'), 'ns: value\n')
    mkdirSync(join(dir, 'logs'), { recursive: true })
    writeFileSync(join(dir, 'logs', 'desktop-host.log'), 'host line\n')
    mkdirSync(join(dir, 'crashes'), { recursive: true })
    writeFileSync(join(dir, 'crashes', 'dump.dmp'), 'crash')
    writeFileSync(join(dir, '.credentials.yaml'), 'DEEPSEEK_API_KEY: sk-secret-value\nOTHER: 123\n')

    const zipPath = join(dir, 'out.zip')
    const entries = await collectDiagnosticBundle(dir, zipPath)
    expect(entries).toEqual(expect.arrayContaining([
      'sessions/s-1/events.jsonl',
      'settings.yaml',
      'logs/desktop-host.log',
      'crashes/dump.dmp',
      'credentials.md',
    ]))
    const names = await zipEntries(zipPath)
    expect(names).toEqual(expect.arrayContaining([
      'sessions/s-1/events.jsonl',
      'settings.yaml',
      'logs/desktop-host.log',
      'crashes/dump.dmp',
      'credentials.md',
    ]))
    expect(names).not.toContain('.credentials.yaml')
  })

  it('omits absent trees and optional files', async () => {
    const dir = home()
    mkdirSync(join(dir, 'sessions'), { recursive: true })
    writeFileSync(join(dir, 'sessions', 'a.jsonl'), 'a')
    const zipPath = join(dir, 'out2.zip')
    const entries = await collectDiagnosticBundle(dir, zipPath)
    expect(entries).toEqual(['sessions/a.jsonl'])
  })
})
