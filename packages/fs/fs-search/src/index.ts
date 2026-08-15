/**
 * Host-side workspace search backing the codebase `@` reference: a bounded
 * recursive walk over one workspace root returning file/directory matches by
 * basename and relative path. The walk approximates gitignore semantics for
 * v1 — VCS metadata and `node_modules` are never entered, dot-directories are
 * listed but not recursed (the browser-picker hidden convention) — and is
 * bounded by an examined-entry cap plus a result limit, so a huge tree can
 * never stall the input. Read-only: the service never mutates the tree and
 * holds no state across calls.
 * @module @deepseek-ai/dsh-fs-search
 */

import { readdir } from 'node:fs/promises'
import { basename, join, relative, sep } from 'node:path'
import { Context, Service } from '@deepseek-ai/cordis'

/** One workspace search request (the wire `host.search` payload, shape-mapped). */
export interface FsSearchRequest {
  /** Absolute workspace root; every returned path stays inside it. */
  root: string
  /** Case-insensitive substring filter over basename and slash-relative path. */
  query: string
  /** Result cap; the walk stops once this many matches are collected. */
  limit?: number
}

/** Entry kind of one search hit. */
export type FsSearchEntryType = 'file' | 'directory'

/** One search hit. */
export interface FsSearchEntry {
  /** Absolute host path (the client never joins path segments itself). */
  path: string
  /** Base name shown in a candidate row. */
  name: string
  /** Entry kind. */
  type: FsSearchEntryType
  /** Path relative to the search root, forward-slash separated. */
  relative: string
}

/** Structured outcome of one workspace search. */
export type FsSearchResult =
  | { readonly ok: true; readonly items: FsSearchEntry[]; readonly truncated: boolean }
  | { readonly ok: false; readonly code: 'search-failed' | 'internal'; readonly message: string }

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Host-side workspace search backing `host.search` (mounted by the base bundle). */
    fsSearch: FsSearchService
  }
}

/** Cordis plugin name used by loader diagnostics. */
export const name = 'fs-search'

/** Directory names never entered and never listed: VCS metadata and dependency trees. */
const SKIP_DIRECTORIES = new Set(['.git', '.hg', '.svn', '.bzr', 'CVS', 'node_modules'])

/** Directory names listed as candidates but not recursed (the hidden convention). */
function isHiddenDirectory(entryName: string): boolean {
  return entryName.startsWith('.')
}

/** Examined-entry bound: a huge tree cannot stall the input beyond this many dirents. */
const EXAMINED_CAP = 1_500

/**
 * The workspace search service. Registered as `ctx.fsSearch`; the api gateway
 * reaches it lazily via `ctx.get` (optional composition — the
 * `search-unavailable` error covers profiles without it). Read-only and
 * stateless: every call walks the requested root afresh against the caller's
 * signal, so a disconnect or query change aborts the walk in flight.
 */
export default class FsSearchService extends Service {
  /**
   * @param ctx - plugin context.
   */
  constructor(ctx: Context) {
    super(ctx, 'fsSearch')
  }

  /**
   * Search one workspace root for file/directory matches.
   *
   * Matching is a case-insensitive substring check over the entry's base name
   * and its slash-relative path; an empty query matches every visited entry
   * (the walk's natural top-down order makes that a shallow browse). VCS
   * metadata and `node_modules` are never visited; hidden directories are
   * listed but not recursed. The walk examines at most {@link EXAMINED_CAP}
   * entries and collects at most `limit` results, flagging `truncated` when
   * either bound cut it short. An unreadable subdirectory is skipped; an
   * unreadable root fails the search.
   *
   * @param request - root, query, and optional result cap.
   * @param signal - caller cancellation; an abort stops the walk.
   * @returns the bounded hit list, or the structured failure.
   */
  async search(request: FsSearchRequest, signal: AbortSignal): Promise<FsSearchResult> {
    const limit = request.limit ?? 25
    const query = request.query.toLowerCase()
    const items: FsSearchEntry[] = []
    const walk = { examined: 0, truncated: false }
    try {
      await this.walk({
        root: request.root,
        directory: request.root,
        query,
        limit,
        items,
        walk,
        signal,
      })
      items.sort((a, b) => (a.relative < b.relative ? -1 : a.relative > b.relative ? 1 : 0))
      return { ok: true, items, truncated: walk.truncated }
    } catch (error) {
      if (signal.aborted) {
        return { ok: false, code: 'internal', message: 'workspace search was aborted' }
      }
      if (error instanceof FsSearchError) {
        return { ok: false, code: 'search-failed', message: error.message }
      }
      return {
        ok: false,
        code: 'internal',
        message: error instanceof Error ? error.message : String(error),
      }
    }
  }

  /**
   * Depth-first walk collecting matches. Recursion is bounded by the examined
   * cap and the result limit; hitting either sets `truncated` and stops.
   * @param state - walk context (root, filter, bounds, accumulators).
   */
  private async walk(state: {
    readonly root: string
    readonly directory: string
    readonly query: string
    readonly limit: number
    readonly items: FsSearchEntry[]
    readonly walk: { examined: number; truncated: boolean }
    readonly signal: AbortSignal
  }): Promise<void> {
    const { directory, signal } = state
    signal.throwIfAborted()
    if (state.walk.examined >= EXAMINED_CAP || state.items.length >= state.limit) {
      state.walk.truncated = true
      return
    }
    let entries
    try {
      entries = await readdir(directory, { withFileTypes: true })
    } catch (error) {
      // The root failing surfaces as search-failed; an unreadable child is
      // skipped so one bad subtree cannot sink the whole search.
      if (directory === state.root) {
        throw new FsSearchError(`cannot read search root "${state.root}": ${messageOf(error)}`)
      }
      return
    }
    for (const entry of entries) {
      signal.throwIfAborted()
      if (SKIP_DIRECTORIES.has(entry.name)) continue
      state.walk.examined += 1
      if (state.walk.examined > EXAMINED_CAP || state.items.length >= state.limit) {
        state.walk.truncated = true
        return
      }
      const isDirectory = entry.isDirectory()
      const isSymbolicLink = entry.isSymbolicLink()
      // Symlinked directories are listed but never followed (cycles); file
      // symlinks are skipped entirely — their target may live outside the
      // root, and relative-identity semantics are P2-D2 territory.
      if (isSymbolicLink && !isDirectory) continue
      const path = join(directory, entry.name)
      const rel = state.root === directory
        ? entry.name
        : relative(state.root, path).split(sep).join('/')
      const name = basename(path)
      if (name.toLowerCase().includes(state.query) || rel.toLowerCase().includes(state.query)) {
        state.items.push({ path, name, type: isDirectory || isSymbolicLink ? 'directory' : 'file', relative: rel })
      }
      if (isDirectory && !isHiddenDirectory(entry.name)) {
        await this.walk({
          ...state,
          directory: path,
        })
      }
    }
  }
}

/** Root-level read failure carrying the workspace name (mapped to `search-failed`). */
class FsSearchError extends Error {}

/** Message text of an unknown thrown value. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
