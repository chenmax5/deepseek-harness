/**
 * Staged write mode: the per-session opt-in flag and the host-side stage store.
 *
 * The flag is a durable session event (`tools/staged-writes`) folded exactly
 * like `approval/policy` or `sandbox/mode` — an opt-in session config seam the
 * write-class tools consult at execute time. When enabled, the write/edit
 * tools route their mutation through `ctx.fsStage` instead of the filesystem
 * seam: the would-be hunk is recorded OFF DISK, the tool returns the patch,
 * and only the operator's explicit Approve (via `host.applyPatch(apply)`, the
 * slice-B forward path) lands it.
 *
 * The stage store is session-scoped bookkeeping for that lifecycle: entries
 * carry a timestamp, expire after a generous TTL, and are reported dropped
 * (never silently applied) when abandoned — on TTL expiry or when the owning
 * agent is disposed. `host.setStagedWrites` toggles the flag; the api proxy
 * reaches the service lazily so profiles without the package answer
 * `staged-unavailable`.
 *
 * @module @deepseek-ai/dsh-fs-stage
 */

import { Context, Service } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-agent'
import type { Session, SessionEvent } from '@deepseek-ai/dsh-session'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import z from '@deepseek-ai/schemastery'

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /**
     * The session's staged-write mode was switched — log-only (like
     * `approval/*`; NOT a surface event, carries no `surfaceOp`): durable and
     * replayable, never in the model transcript. The LAST such event is the
     * session's override ({@link effectiveStagedWrites}); an absent event
     * means the deployment default (off). The write-class tools fold this at
     * execute time and, when enabled, stage their hunk instead of writing.
     */
    'tools/staged-writes': {
      /** Whether write/edit/str_replace_editor hold changes off disk in this session. */
      enabled: boolean
    }
    /**
     * Staged-but-unapproved hunks were dropped (abandoned) — log-only audit
     * (like `approval/*`): durable and replayable, never a surface event. The
     * store appends it when hunks expire past the TTL or their owning agent is
     * disposed; nothing is ever silently applied.
     */
    'fs-stage/dropped': {
      /** Tool-facing paths of the hunks that were dropped without approval. */
      paths: string[]
    }
  }
}

/**
 * The session's staged-write override: the last `tools/staged-writes` event, or undefined when the session never switched.
 * @param events - the session's durable event list, newest last.
 * @returns the override, or undefined when the session never switched.
 */
export function effectiveStagedWrites(events: readonly SessionEvent[]): boolean | undefined {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index] as SessionEvent
    if (event.type === 'tools/staged-writes') return event.data.enabled
  }
  return undefined
}

/**
 * THE write path for a session's staged-write override: appends exactly one
 * `tools/staged-writes` event — the switch IS its event; nothing mutates mode
 * state out of band.
 * @param session - the session the override belongs to.
 * @param enabled - whether subsequent write-class calls in this session stage.
 */
export function setStagedWrites(session: Session, enabled: boolean): void {
  session.append('tools/staged-writes', { enabled })
}

/** One staged hunk: the write/edit tool result shape, recorded off disk. */
export interface FsStageHunk {
  /** Tool-facing path (the raw tool argument; relative paths resolve against the session cwd when applied). */
  path: string
  /** Literal content BEFORE the change; null means the change would create the file. */
  oldText: string | null
  /** Literal content AFTER the change. */
  newText: string
}

/** One staged-hunk record request. */
export interface FsStageRequest {
  /** The session that owns the staged hunk. */
  sessionId: SessionId
  /** The hunk held off disk pending approval. */
  hunk: FsStageHunk
}

/** Plugin config — all optional; `static Config` supplies the defaults. */
export interface Config {
  /**
   * How long a staged-but-unapproved hunk may sit in the store before it is
   * reported dropped (abandoned). Generous by design: the operator reviews
   * after the turn settles, so a short TTL would drop intended work.
   */
  ttlMs?: number
}

/** Cordis plugin name used by loader diagnostics. */
export const name = 'fs-stage'

/** Services required by the stage store. */
export const inject = ['fs']

/**
 * The staged-write store. Registered as `ctx.fsStage`; the write/edit tools
 * record hunks here under staged mode, and the api proxy toggles the session
 * flag and reports dropped hunks through it (optional composition — the
 * `staged-unavailable` error covers profiles without it).
 */
export default class FsStageService extends Service {
  /** Loader validation and defaults for the optional TTL policy. */
  static Config: z<Config> = z.object({
    ttlMs: z.natural().min(1).default(60 * 60 * 1000),
  })

  /** Per-session staged hunks, keyed by hunk path (one pending change per path). */
  private readonly staged = new Map<SessionId, Map<string, { hunk: FsStageHunk; stagedAt: number }>>()
  /** Resolved config: the optional TTL policy (a cordis row without a `config:` block passes no object). */
  private readonly config: Config

  constructor(ctx: Context, config: Config = {}) {
    super(ctx, 'fsStage')
    this.config = config
    const ttlMs = config.ttlMs ?? 60 * 60 * 1000
    if (!Number.isSafeInteger(ttlMs) || ttlMs < 1) {
      throw new Error('fs-stage: ttlMs must be a positive safe integer')
    }
    // A disposed agent abandons its session's staged hunks: report them
    // dropped and clear them, never silently apply.
    ctx.on('internal/dispatch', (_mode, eventName, args) => {
      if (eventName !== 'agent/disposed') return
      const agent = (args[0] as { agent?: { session?: { id?: string } } } | undefined)?.agent
      const sessionId = agent?.session?.id
      if (sessionId === undefined) return
      const session = this.ctx.get('agents')?.get(sessionId as SessionId)?.session
      const dropped = this.clearAll(sessionId as SessionId)
      if (dropped.length > 0 && session !== undefined) {
        session.append('fs-stage/dropped', { paths: dropped.map(hunk => hunk.path) })
      }
    }, { global: true })
  }

  /**
   * Toggle one live session's staged-write mode: appends the durable
   * `tools/staged-writes` event through the owning agent's session. The write
   * tools fold this at their next execute.
   * @param sessionId - the live session to toggle.
   * @param enabled - whether subsequent write-class calls in the session stage.
   * @throws when no live agent owns the session.
   */
  async setStagedWrites(sessionId: SessionId, enabled: boolean): Promise<void> {
    const agent = this.ctx.get('agents')?.get(sessionId)
    if (agent === undefined) throw new Error(`no live agent for session ${sessionId}`)
    setStagedWrites(agent.session, enabled)
  }

  /**
   * Record one staged hunk for a session, replacing any prior hunk for the
   * same path (one pending change per file). The store never applies; only the
   * operator's Approve path writes.
   * @param request - the session owner and the off-disk hunk.
   * @returns the path recorded, for caller confirmation.
   */
  async stage(request: FsStageRequest): Promise<FsStageRequest['hunk']['path']> {
    let entries = this.staged.get(request.sessionId)
    if (entries === undefined) {
      entries = new Map()
      this.staged.set(request.sessionId, entries)
    }
    this.pruneExpired(request.sessionId)
    entries.set(request.hunk.path, { hunk: request.hunk, stagedAt: Date.now() })
    return request.hunk.path
  }

  /**
   * The session's currently staged hunks (non-expired), in record order.
   * Expired entries are reported dropped and cleared first.
   * @param sessionId - the session whose staged hunks to read.
   * @returns the surviving hunks.
   */
  async list(sessionId: SessionId): Promise<FsStageHunk[]> {
    this.pruneExpired(sessionId)
    const entries = this.staged.get(sessionId)
    return entries === undefined ? [] : [...entries.values()].map(entry => entry.hunk)
  }

  /**
   * Explicitly remove one staged hunk (or all for the session) WITHOUT the
   * dropped report — the operator's Reject path.
   * @param sessionId - the session owning the hunk.
   * @param path - the hunk path to remove; omitted clears the whole session.
   */
  async discard(sessionId: SessionId, path?: string): Promise<void> {
    const entries = this.staged.get(sessionId)
    if (entries === undefined) return
    if (path === undefined) this.staged.delete(sessionId)
    else entries.delete(path)
  }

  /**
   * Report and clear a session's still-staged hunks (abandoned): the operator
   * moved on without approving. Returns the dropped hunks so the caller can
   * surface them; nothing is ever applied.
   * @param sessionId - the session whose remaining hunks are abandoned.
   * @returns the hunks that were dropped.
   */
  async dropped(sessionId: SessionId): Promise<FsStageHunk[]> {
    return this.clearAll(sessionId)
  }

  /** Remove expired entries, reporting them dropped on the session log. */
  private pruneExpired(sessionId: SessionId): void {
    const ttlMs = this.config.ttlMs ?? 60 * 60 * 1000
    const now = Date.now()
    const entries = this.staged.get(sessionId)
    if (entries === undefined) return
    const dropped: FsStageHunk[] = []
    for (const [path, entry] of entries) {
      if (now - entry.stagedAt > ttlMs) {
        entries.delete(path)
        dropped.push(entry.hunk)
      }
    }
    if (dropped.length > 0) {
      this.reportDropped(sessionId, dropped)
    }
  }

  /** Clear all staged hunks for a session and return them. */
  private clearAll(sessionId: SessionId): FsStageHunk[] {
    const entries = this.staged.get(sessionId)
    if (entries === undefined) return []
    this.staged.delete(sessionId)
    return [...entries.values()].map(entry => entry.hunk)
  }

  /** Emit the drop report for a live session (best-effort when the agent is gone). */
  private reportDropped(sessionId: SessionId, dropped: readonly FsStageHunk[]): void {
    const session = this.ctx.get('agents')?.get(sessionId)?.session
    if (session === undefined) return
    session.append('fs-stage/dropped', { paths: dropped.map(hunk => hunk.path) })
  }
}
