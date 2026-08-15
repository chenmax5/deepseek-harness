/**
 * Bounded file logging for the desktop shell: appends lines to a log file
 * under the harness home, rotating to `.1` once the file exceeds the cap so
 * an unbounded crash loop or verbose host cannot grow disk without limit.
 * Pure Node — Electron-free, so the shell unit tests can drive it directly.
 * @module @deepseek-ai/dsh-desktop/logs
 */

import { mkdirSync } from 'node:fs'
import { appendFileSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'

/** Default per-file cap before rotation (2 MiB). */
export const DEFAULT_LOG_CAP_BYTES = 2 * 1024 * 1024

/**
 * Append one line to a rotating log file, creating the directory as needed.
 * When the file already exceeds the cap the current content rolls to
 * `<name>.1` (replacing any previous backup) and the file starts fresh.
 * @param dir - the log directory (created when absent).
 * @param name - the log file name.
 * @param line - the line to append (a trailing newline is added).
 * @param capBytes - rotation cap; defaults to {@link DEFAULT_LOG_CAP_BYTES}.
 */
export function appendLog(dir: string, name: string, line: string, capBytes = DEFAULT_LOG_CAP_BYTES): void {
  const target = join(dir, name)
  try {
    mkdirSync(dir, { recursive: true })
    const size = statSync(target).size
    if (size > capBytes) {
      renameSync(target, join(dir, `${name}.1`))
    }
  } catch {
    // Absent log file (stat ENOENT) is the normal first-append case; any
    // other failure falls through to the append attempt, which surfaces it.
  }
  try {
    appendFileSync(target, `${line}\n`, 'utf8')
  } catch (error) {
    // Logging must never take the shell down; surface to stderr only.
    process.stderr.write(`[desktop] log write failed: ${error instanceof Error ? error.message : String(error)}\n`)
  }
}
