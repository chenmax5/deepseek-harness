/**
 * Staged write mode for the tool-fs mutators: consult the session's
 * `tools.staged-writes` fold and, when on, record the would-be hunk in
 * `ctx.fsStage` instead of mutating the file. The tool returns the patch as its
 * result (the existing diff-card presentation already emits the hunks); only
 * the operator's explicit Approve lands it through `host.applyPatch(apply)`.
 * @module @deepseek-ai/dsh-tool-fs/staged
 */

import type { Context } from '@deepseek-ai/cordis'
import type { ToolExecution } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-fs-stage'
import { effectiveStagedWrites } from '@deepseek-ai/dsh-fs-stage'
import type { SessionId } from '@deepseek-ai/dsh-session/types'

/** One hunk the tool would have written, held off disk pending approval. */
export interface StagedHunk {
  /** Tool-facing path (the resolved display path; the approve path re-resolves it). */
  path: string
  /** Literal content BEFORE the change; null means the change would create the file. */
  oldText: string | null
  /** Literal content AFTER the change. */
  newText: string
}

/**
 * Whether this call's session has staged write mode enabled. Agentless calls
 * never stage (there is no session to own the hunk); a session that exposes no
 * event log (test fakes, agentless projections) is treated as off.
 * @param exec - the tool-execution context; only its optional agent is read.
 * @returns true when the calling session's fold enables staged writes.
 */
export function sessionStaged(exec: ToolExecution): boolean {
  const events = exec.agent?.session?.events
  return events !== undefined && effectiveStagedWrites(events) === true
}

/**
 * The optional stage-store face the tools reach through `ctx.get('fsStage')`.
 * Structural so tool-fs keeps no value edge to the fs-stage package's service.
 */
export interface FsStageServiceLike {
  stage(
    request: { sessionId: SessionId; hunk: StagedHunk },
    signal: AbortSignal,
  ): Promise<string>
}

/**
 * Record one staged hunk for the calling session. Fails loud when staged mode
 * is on but the profile mounts no stage store (misconfiguration, not a silent
 * fallback to a direct write).
 * @param ctx - the plugin context (the stage store is an optional service).
 * @param exec - the tool-execution context naming the owning session.
 * @param hunk - the would-be change.
 * @param signal - caller cancellation.
 */
export async function stageHunk(ctx: Context, exec: ToolExecution, hunk: StagedHunk, signal: AbortSignal): Promise<void> {
  const sessionId = exec.agent?.session.id
  if (sessionId === undefined) throw new Error('staged write requires an agent-owned session')
  const store = ctx.get('fsStage') as FsStageServiceLike | undefined
  if (store === undefined) {
    throw new Error('staged write mode is on but this profile mounts no fsStage service')
  }
  await store.stage({ sessionId, hunk }, signal)
}
