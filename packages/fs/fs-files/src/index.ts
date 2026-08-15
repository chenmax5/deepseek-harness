/**
 * Host-side file-content capability backing the built-in editor: read one
 * file's text, write one file, and list one directory level (files and
 * directories) over the filesystem seam (`ctx.fs`), resolved exactly like the
 * tools. The operator's explicit Save in the editor is the authorization, so
 * this service writes directly through the same atomic provider machinery the
 * tools use — the same discipline as the diff-patch writer. Every method is
 * bounded by the caller's signal and fails with a structured code the api
 * gateway maps onto the wire.
 * @module @deepseek-ai/dsh-fs-files
 */

import { join } from 'node:path'
import { Context, Service } from '@deepseek-ai/cordis'
import type { FsTarget } from '@deepseek-ai/dsh-fs'
import { FsError } from '@deepseek-ai/dsh-fs'
import type {} from '@deepseek-ai/dsh-fs'

/** One file-addressed request (relative paths resolve against the optional cwd). */
export interface FsFileRequest {
  /** Tool-facing path; relative paths resolve against `cwd` when given. */
  path: string
  /** Optional resolution base (usually the session workspace root). */
  cwd?: string
}

/** A file write: content plus the addressing. */
export interface FsWriteFileRequest extends FsFileRequest {
  /** Full new file text. */
  content: string
}

/** One directory-listing row (files and directories). */
export interface FsListResultEntry {
  /** Base name shown in a tree row. */
  name: string
  /** Absolute host path (the client never joins path segments itself). */
  path: string
  /** Entry kind. */
  type: 'file' | 'directory'
  /** Hidden by the host platform's convention (dot-prefixed on POSIX). */
  hidden: boolean
}

/** Structured outcome of a file read. */
export type FsFileResult =
  | { readonly ok: true; readonly path: string; readonly content: string }
  | { readonly ok: false; readonly code: 'file-not-found' | 'internal'; readonly message: string }

/** Structured outcome of a file write. */
export type FsWriteResult =
  | { readonly ok: true; readonly path: string }
  | { readonly ok: false; readonly code: 'file-not-found' | 'internal'; readonly message: string }

/** Structured outcome of a directory listing. */
export type FsListResult =
  | { readonly ok: true; readonly path: string; readonly entries: FsListResultEntry[]; readonly truncated: boolean }
  | { readonly ok: false; readonly code: 'file-not-found' | 'internal'; readonly message: string }

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Host-side file-content service backing `host.readFile`/`writeFile`/`listFiles` (mounted by the base bundle). */
    fsFiles: FsFilesService
  }
}

/** Cordis plugin name used by loader diagnostics. */
export const name = 'fs-files'

/**
 * The file-content service. Registered as `ctx.fsFiles`; the api gateway
 * reaches it lazily via `ctx.get` (optional composition — the
 * `file-unavailable` error covers profiles without it).
 */
export default class FsFilesService extends Service {
  static inject = ['fs']

  /**
   * @param ctx - plugin context carrying the filesystem seam.
   */
  constructor(ctx: Context) {
    super(ctx, 'fsFiles')
  }

  /**
   * Read one file's full text.
   * @param request - path plus optional resolution base.
   * @param signal - caller cancellation; an abort stops the read.
   * @returns the content, or the structured failure.
   */
  async read(request: FsFileRequest, signal: AbortSignal): Promise<FsFileResult> {
    try {
      const target = await this.resolve(request, signal)
      const content = await this.ctx.fs.readText(target, signal)
      return { ok: true, path: target.displayPath, content }
    } catch (error) {
      return failureOf(error, signal)
    }
  }

  /**
   * Write one file's full text (the editor Save is the authorization).
   * @param request - path, content, and optional resolution base.
   * @param signal - caller cancellation; an abort stops the write.
   * @returns the written display path, or the structured failure.
   */
  async write(request: FsWriteFileRequest, signal: AbortSignal): Promise<FsWriteResult> {
    try {
      const target = await this.resolve(request, signal)
      await this.ctx.fs.writeText(target, request.content, undefined, signal, undefined)
      return { ok: true, path: target.displayPath }
    } catch (error) {
      return failureOf(error, signal)
    }
  }

  /**
   * List one directory level (files and directories, name-sorted by the seam).
   * @param request - directory path plus optional resolution base.
   * @param signal - caller cancellation; an abort stops the listing.
   * @returns the bounded child rows, or the structured failure.
   */
  async list(request: FsFileRequest, signal: AbortSignal): Promise<FsListResult> {
    try {
      const target = await this.resolve(request, signal)
      const entries = await this.ctx.fs.listDir(target, signal)
      return {
        ok: true,
        path: target.displayPath,
        entries: entries.map(entry => ({
          name: entry.name,
          path: join(target.displayPath, entry.name),
          type: entry.type === 'directory' ? 'directory' : 'file',
          hidden: entry.name.startsWith('.'),
        })),
        truncated: false,
      }
    } catch (error) {
      return failureOf(error, signal)
    }
  }

  private async resolve(request: FsFileRequest, signal: AbortSignal): Promise<FsTarget> {
    return this.ctx.fs.resolve(
      request.path,
      request.cwd === undefined ? { signal } : { cwd: request.cwd, signal },
    )
  }
}

/** Map a thrown fs-seam failure onto the structured outcome. */
function failureOf(error: unknown, signal: AbortSignal):
  | { readonly ok: false; readonly code: 'file-not-found' | 'internal'; readonly message: string } {
  if (signal.aborted) {
    return { ok: false, code: 'internal', message: 'file operation was aborted' }
  }
  if (error instanceof FsError && error.code === 'FS_NOT_FOUND') {
    return { ok: false, code: 'file-not-found', message: messageOf(error) }
  }
  return { ok: false, code: 'internal', message: messageOf(error) }
}

/** Message text of an unknown thrown value. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
