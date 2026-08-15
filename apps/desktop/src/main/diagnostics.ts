/**
 * Problem-diagnostic bundle: one-click export of the harness home's support
 * material — session logs, settings, shell logs, crash dumps — as a zip.
 * Credentials are NEVER exported: `.credentials.yaml` is reduced to a
 * presence summary (ref names only), and the OS keychain is untouched. Pure
 * Node + archiver — Electron-free, so the shell unit tests drive it directly.
 * @module @deepseek-ai/dsh-desktop/diagnostics
 */

import { createWriteStream } from 'node:fs'
import { readFile, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import archiver from 'archiver'

/** Collected relative paths inside the bundle (the zip's entry list). */
export type DiagnosticEntries = readonly string[]

/** Directory names under the home that the bundle includes (recursively). */
const INCLUDED_TREES = ['sessions', 'logs', 'crashes'] as const

/** Individual home files the bundle includes verbatim. */
const INCLUDED_FILES = ['settings.yaml'] as const

/** Recursion depth cap for tree collection (a runaway session dir cannot blow the bundle). */
const MAX_DEPTH = 6

/** Normalize a collected relative path to POSIX separators (zip entry names). */
function posix(rel: string): string {
  return rel.split('\\').join('/')
}

/** Add one file to the archive (synchronous archiver call). */
function addFile(
  archive: archiver.Archiver,
  homeDir: string,
  rel: string,
  entries: string[],
): void {
  archive.file(join(homeDir, rel), { name: posix(rel) })
  entries.push(posix(rel))
}
/** Recursively add one home subtree to the archive (depth-capped, deterministic order). */
async function addTree(
  archive: archiver.Archiver,
  homeDir: string,
  rel: string,
  entries: string[],
  depth: number,
): Promise<void> {
  const absolute = join(homeDir, rel)
  let info
  try {
    info = await stat(absolute)
  } catch {
    return // absent tree (no logs/crashes yet) is fine
  }
  if (!info.isDirectory()) {
    addFile(archive, homeDir, rel, entries)
    return
  }
  const children = (await readdir(absolute)).sort()
  for (const child of children) {
    const childRel = join(rel, child)
    if (depth >= MAX_DEPTH) {
      // At the depth cap a directory contributes a placeholder marker only.
      archive.append(`<truncated at depth ${MAX_DEPTH}>`, { name: posix(childRel) })
      entries.push(posix(childRel))
      continue
    }
    const childInfo = await stat(join(homeDir, childRel))
    if (childInfo.isDirectory()) {
      await addTree(archive, homeDir, childRel, entries, depth + 1)
    } else {
      addFile(archive, homeDir, childRel, entries)
    }
  }
}

/** Reduce the credentials file to a presence summary (ref names only, never values). */
async function credentialPresence(homeDir: string): Promise<string | undefined> {
  let raw: string
  try {
    raw = await readFile(join(homeDir, '.credentials.yaml'), 'utf8')
  } catch {
    return undefined
  }
  const refs: string[] = []
  for (const line of raw.split(/\r?\n/)) {
    const match = /^([A-Za-z0-9_.-]+)\s*:/.exec(line)
    if (match !== null && match[1] !== undefined) refs.push(match[1])
  }
  if (refs.length === 0) return undefined
  return [
    '# Credential presence only — values are never exported.',
    ...refs.map(ref => `${ref}: <present>`),
    '',
  ].join('\n')
}

/**
 * Collect the diagnostic bundle: zip the home's support material into
 * `zipPath` and return the collected entry list. The zip is written
 * atomically-ish (a failure before finalize leaves no partial artifact is not
 * guaranteed — the caller owns cleanup of a failed target).
 * @param homeDir - the harness home (session/config/log root).
 * @param zipPath - the target zip file path.
 * @returns the zip's entry list (relative names).
 * @throws when the archive stream fails or the target is unwritable.
 */
export async function collectDiagnosticBundle(homeDir: string, zipPath: string): Promise<DiagnosticEntries> {
  const entries: string[] = []
  const output = createWriteStream(zipPath)
  const archive = archiver('zip', { zlib: { level: 9 } })
  const settled = new Promise<void>((resolve, reject) => {
    output.on('close', resolve)
    output.on('error', reject)
    archive.on('error', reject)
  })
  archive.pipe(output)
  for (const tree of INCLUDED_TREES) {
    await addTree(archive, homeDir, tree, entries, 0)
  }
  for (const file of INCLUDED_FILES) {
    const absolute = join(homeDir, file)
    try {
      if ((await stat(absolute)).isFile()) addFile(archive, homeDir, file, entries)
    } catch {
      // absent optional file: skip
    }
  }
  const presence = await credentialPresence(homeDir)
  if (presence !== undefined) {
    archive.append(presence, { name: 'credentials.md' })
    entries.push('credentials.md')
  }
  await archive.finalize()
  await settled
  return entries
}
