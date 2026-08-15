/**
 * Desktop action execution: the native menu/tray/deep-link actions mapped onto
 * the api client, the commands remote, and the sessions/workspaces services.
 * Pure over the injected face so the mapping is unit-testable without a
 * browser or the client runtime.
 * @module @deepseek-ai/dsh-client-ui-desktop/actions
 */

import type { DesktopMenuAction } from '@deepseek-ai/dsh-host-apiproxy/api/desktop'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { IApiClient } from '@deepseek-ai/dsh-client-connection/client'
import type { SessionSwitchRow } from './session-switch.ts'

/** The execution face the action runner needs (connection api + commands + sessions seam). */
export interface DesktopActionFace {
  api: IApiClient
  /** The commands remote's execute (bare host command line, e.g. `/permission`). */
  commands: { execute(sessionId: SessionId, line: string): Promise<{ ok: boolean; text?: string }> }
  /**
   * The session-activation seam: the switch rows plus the open/start/create
   * verbs the actions drive. Wired from `ctx.sessions` / `ctx.workspaces`;
   * ids travel as plain strings so the seam stays dependency-free.
   */
  sessions: {
    /** The Cmd/Ctrl+1..9 switching rows (host order, blanks excluded). */
    list(): readonly SessionSwitchRow[]
    /** Select one listed session as current. */
    open(sessionId: string): void
    /** The New Session flow: connect the explicit, current, or recent Workspace and open it. */
    startSession(workspaceId?: string): void
    /** Register an existing path as a Workspace. */
    createWorkspace(input: { path: string }): Promise<{ workspaceId: string }>
  }
}

/** One desktop action outcome, for palette/notify surfaces. */
export type DesktopActionResult =
  | { ok: true; message: string }
  | { ok: false; message: string }

function fail(error: unknown): DesktopActionResult {
  return { ok: false, message: error instanceof Error ? error.message : String(error) }
}

/** Poll cadence while waiting for the session list to carry a deep-link target. */
const SESSION_POLL_MS = 150
/** Upper bound on the same wait (cold boot: the list loads asynchronously). */
const SESSION_WAIT_MS = 4000

/**
 * Wait for one session to appear in the switch rows (cold boot) and open it.
 * @param face - the execution face.
 * @param sessionId - the targeted session id.
 * @returns true when opened, false when the deadline passed without it.
 */
async function waitAndOpenSession(face: DesktopActionFace, sessionId: string): Promise<boolean> {
  const deadline = Date.now() + SESSION_WAIT_MS
  for (;;) {
    if (face.sessions.list().some(row => row.sessionId === sessionId)) {
      face.sessions.open(sessionId)
      return true
    }
    if (Date.now() >= deadline) return false
    await new Promise(resolve => setTimeout(resolve, SESSION_POLL_MS))
  }
}

/**
 * Run one desktop action.
 * @param action - the structured menu/tray/deep-link action.
 * @param face - the api/commands/sessions execution face.
 * @param sessionId - the session the action addresses (permission switching);
 * undefined when no session exists — only that action can fail on it.
 * @returns the outcome for palette/notify feedback.
 */
export async function runDesktopAction(
  action: DesktopMenuAction,
  face: DesktopActionFace,
  sessionId: SessionId | undefined,
): Promise<DesktopActionResult> {
  switch (action.kind) {
    case 'new-session': {
      try {
        const response = await face.api.sessions.create({})
        if (!response.result.ok) return fail(response.result.error)
        return { ok: true, message: `new-session:${response.result.value.sessionId}` }
      } catch (error) {
        return fail(error)
      }
    }
    case 'open-workspace': {
      try {
        const picked = await face.api.host.pickDirectory({}, new AbortController().signal)
        if (!picked.result.ok) return fail(picked.result.error)
        const path = picked.result.value.path
        if (path === null) return { ok: true, message: 'open-workspace:cancelled' }
        const created = await face.sessions.createWorkspace({ path })
        return { ok: true, message: `open-workspace:${created.workspaceId}` }
      } catch (error) {
        return fail(error)
      }
    }
    case 'permission-preset': {
      try {
        if (sessionId === undefined) {
          return { ok: false, message: 'permission-preset:no-session' }
        }
        const result = await face.commands.execute(sessionId, '/permission')
        return result.ok
          ? { ok: true, message: 'permission-preset:done' }
          : fail(new Error(result.text ?? 'permission command failed'))
      } catch (error) {
        return fail(error)
      }
    }
    case 'activate-session': {
      // 1-based accelerator index (Cmd/Ctrl+1..9) into the switch rows.
      const target = face.sessions.list()[action.index - 1]
      if (target === undefined) {
        return { ok: false, message: `activate-session:no-session-${action.index}` }
      }
      face.sessions.open(target.sessionId)
      return { ok: true, message: `activate-session:${target.sessionId}` }
    }
    case 'open-session': {
      // Palette jump by explicit id; unknown ids fail loudly (never a silent
      // no-op that leaves the operator on the wrong conversation).
      if (!face.sessions.list().some(row => row.sessionId === action.sessionId)) {
        return { ok: false, message: `open-session:unknown-${action.sessionId}` }
      }
      face.sessions.open(action.sessionId)
      return { ok: true, message: `open-session:${action.sessionId}` }
    }
    case 'deep-link-open': {
      try {
        const { workspace, session } = action
        if (session !== undefined) {
          const opened = await waitAndOpenSession(face, session)
          return opened
            ? { ok: true, message: `deep-link-open:${session}` }
            : { ok: false, message: `deep-link-open:session-not-found:${session}` }
        }
        if (workspace !== undefined) {
          const created = await face.sessions.createWorkspace({ path: workspace })
          face.sessions.startSession(created.workspaceId)
          return { ok: true, message: `deep-link-open:workspace:${workspace}` }
        }
        // Focus-only link (no target params): nothing to apply.
        return { ok: true, message: 'deep-link-open:focus-only' }
      } catch (error) {
        return fail(error)
      }
    }
    default: {
      // The closed union is exhaustive; keep a loud default for a payload
      // arriving over the wire from a future shell version.
      const name = (action as { kind?: unknown }).kind
      return { ok: false, message: `unknown desktop action ${JSON.stringify(name)}` }
    }
  }
}
