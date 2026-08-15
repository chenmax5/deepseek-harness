/**
 * Shell file log: bounded appends with `.1` rotation.
 */

import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { appendLog, DEFAULT_LOG_CAP_BYTES } from '../src/main/logs.ts'

let dir: string | undefined

afterEach(() => {
  if (dir !== undefined) {
    rmSync(dir, { recursive: true, force: true })
    dir = undefined
  }
})

function home(): string {
  dir ??= mkdtempSync(join(tmpdir(), 'dsh-desktop-log-'))
  return dir
}

describe('appendLog', () => {
  it('creates the directory and appends lines', () => {
    const root = home()
    appendLog(root, 'desktop.log', 'first')
    appendLog(root, 'desktop.log', 'second')
    const content = readFileSync(join(root, 'desktop.log'), 'utf8')
    expect(content).toBe('first\nsecond\n')
  })

  it('rotates to .1 once the file exceeds the cap and starts fresh', () => {
    const root = home()
    const cap = 64
    // Fill just under the cap, then cross it.
    appendLog(root, 'desktop.log', 'x'.repeat(cap - 10), cap)
    appendLog(root, 'desktop.log', 'y'.repeat(cap - 10), cap)
    expect(statSync(join(root, 'desktop.log')).size).toBeGreaterThan(cap)
    // One more append rotates: current rolls to .1, the file restarts.
    appendLog(root, 'desktop.log', 'fresh', cap)
    expect(readFileSync(join(root, 'desktop.log'), 'utf8')).toBe('fresh\n')
    expect(readFileSync(join(root, 'desktop.log.1'), 'utf8')).toContain('xxx')
  })

  it('tolerates an absent file on first append', () => {
    const root = home()
    expect(() => { appendLog(root, 'nested.log', 'hello') }).not.toThrow()
    expect(readFileSync(join(root, 'nested.log'), 'utf8')).toBe('hello\n')
  })

  it('respects the default cap constant', () => {
    expect(DEFAULT_LOG_CAP_BYTES).toBeGreaterThan(0)
    expect(DEFAULT_LOG_CAP_BYTES).toBe(2 * 1024 * 1024)
  })

  it('does not throw on an unwritable target', () => {
    // Point at a path whose parent is a regular file: mkdir/append both fail.
    const root = home()
    const blocker = join(root, 'blocker')
    writeFileSync(blocker, 'not a dir')
    expect(() => { appendLog(join(blocker, 'logs'), 'desktop.log', 'x') }).not.toThrow()
  })
})
