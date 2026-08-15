/**
 * Diff-patch write path for the review UI: applies or reverts one write/edit
 * tool hunk over `ctx.fs`, resolved against the session's workspace cwd
 * exactly like the tool call that produced it. The operator's explicit
 * accept/reject in the UI is the authorization, so this service mutates the
 * file directly through the same atomic provider machinery the tools use —
 * no re-entry into the approval waterfall. Drift is fail-fast: a file whose
 * content no longer matches the hunk baseline is never overwritten.
 * @module @deepseek-ai/dsh-fs-patch
 */

import { Context, Service } from '@deepseek-ai/cordis'
// Type-only: pulls the dsh-agent Context merge (`ctx.agents: AgentRegistry`)
// into this program so `ctx.get('agents')` is typed.
import type {} from '@deepseek-ai/dsh-agent'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type {} from '@deepseek-ai/dsh-fs'

/**
 * One diff hunk, as the write/edit tool views emit it: the literal content
 * before and after the change for one file. Structurally identical to the
 * wire `PatchHunk` the api gateway passes through (the gateway maps by shape,
 * keeping this fs-group package free of the protocol layer).
 */
export interface FsPatchHunk {
  /** Tool-facing path; relative paths resolve against the session workspace cwd. */
  path: string
  /** Literal content BEFORE the change; null means the change created the file. */
  oldText: string | null
  /** Literal content AFTER the change. */
  newText: string
}

/**
 * One patch application request. `revert` (the review reject path) replaces
 * the applied `newText` with `oldText`; `apply` (the staged-mode forward
 * path) replaces `oldText` with `newText`, creating the file when `oldText`
 * is null.
 */
export interface FsPatchRequest {
  sessionId: SessionId
  hunk: FsPatchHunk
  direction: 'apply' | 'revert'
}

/**
 * Structured outcome of one patch application. The error codes are the wire
 * codes the api gateway maps onto RpcError (`patch-conflict`,
 * `session-not-found`, `internal`), so the service needs no exception crossing.
 */
export type FsPatchResult =
  | { readonly ok: true; readonly path: string }
  | {
    readonly ok: false
    readonly code: 'patch-conflict' | 'session-not-found' | 'internal'
    readonly message: string
  }

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Host-side diff-patch writer backing `host.applyPatch` (mounted by the base bundle). */
    fsPatch: FsPatchService
  }
}

/** Cordis plugin name used by loader diagnostics. */
export const name = 'fs-patch'

/**
 * The patch service. Registered as `ctx.fsPatch`; the api gateway reaches it
 * lazily via `ctx.get` (optional composition — the `patch-unavailable` error
 * covers profiles without it).
 */
export default class FsPatchService extends Service {
  static inject = ['fs']

  /**
   * @param ctx - plugin context carrying the filesystem seam.
   */
  constructor(ctx: Context) {
    super(ctx, 'fsPatch')
  }

  /**
   * Apply or revert one hunk on the session workspace.
   *
   * - `revert` (the review reject path): the file must still contain the
   *   applied `newText`; it is replaced by `oldText`. A hunk whose
   *   `oldText` is null created the file and is not revertible in v1 (the
   *   fs seam has no delete).
   * - `apply` (the staged-mode forward path): the file must contain
   *   `oldText` (or be absent for a create), which is replaced by
   *   `newText`.
   *
   * @param request - the wire payload: session id, the verbatim hunk, and the direction.
   * @param signal - caller cancellation; an abort during a mutation aborts the provider call.
   * @returns the structured outcome.
   */
  async apply(request: FsPatchRequest, signal: AbortSignal): Promise<FsPatchResult> {
    const agents = this.ctx.get('agents')
    const agent = agents?.get(request.sessionId)
    if (agent === undefined) {
      return {
        ok: false,
        code: 'session-not-found',
        message: `no live agent for session ${request.sessionId}`,
      }
    }
    const cwd = agent.session.header.cwd
    const { hunk } = request
    try {
      // exactOptionalPropertyTypes: only carry cwd when the session has one.
      const target = await this.ctx.fs.resolve(
        hunk.path,
        cwd === undefined ? { signal } : { cwd, signal },
      )
      const current = await this.ctx.fs.readText(target, signal)
      if (request.direction === 'revert') {
        if (hunk.oldText === null) {
          return {
            ok: false,
            code: 'patch-conflict',
            message: 'created-file hunks cannot be reverted (the fs seam has no delete)',
          }
        }
        if (!current.includes(hunk.newText)) {
          return {
            ok: false,
            code: 'patch-conflict',
            message: 'file content drifted from the applied change; refusing to overwrite',
          }
        }
        await this.ctx.fs.editText(
          target,
          { oldString: hunk.newText, newString: hunk.oldText, replaceAll: false },
          undefined,
          signal,
          undefined,
        )
        return { ok: true, path: target.displayPath }
      }
      // apply (staged-mode forward): the baseline must still hold.
      if (hunk.oldText === null) {
        await this.ctx.fs.writeText(target, hunk.newText, undefined, signal, undefined)
        return { ok: true, path: target.displayPath }
      }
      if (!current.includes(hunk.oldText)) {
        return {
          ok: false,
          code: 'patch-conflict',
          message: 'file content drifted from the patch baseline; refusing to overwrite',
        }
      }
      await this.ctx.fs.editText(
        target,
        { oldString: hunk.oldText, newString: hunk.newText, replaceAll: false },
        undefined,
        signal,
        undefined,
      )
      return { ok: true, path: target.displayPath }
    } catch (error) {
      if (signal.aborted) {
        return { ok: false, code: 'internal', message: 'patch was aborted' }
      }
      return { ok: false, code: 'internal', message: error instanceof Error ? error.message : String(error) }
    }
  }
}
