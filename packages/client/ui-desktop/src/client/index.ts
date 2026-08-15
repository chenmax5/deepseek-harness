/**
 * Desktop integration plugin, browser half: listens for the shell's native
 * menu/tray/deep-link actions (`dshDesktop.onMenuAction`) and runs them
 * through the api client and the sessions/workspaces services, and registers
 * the command-palette overlay (Cmd/Ctrl+K) into the conversation input
 * overlay.
 * @module @deepseek-ai/dsh-client-ui-desktop/client
 */

import type { ClientContext, WorkspaceId } from '@deepseek-ai/dsh-client-runtime/client'
import type { ConnectionHandle } from '@deepseek-ai/dsh-client-connection/client'
// Type-only: pulls the 'shell.overlay' SlotMap declaration (the key's owner)
// into this program so the overlay registration below typechecks against the
// real declaration — no runtime edge to ui-layout.
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type { DesktopMenuAction, DesktopRendererBridge } from '@deepseek-ai/dsh-host-apiproxy/api/desktop'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { runDesktopAction, type DesktopActionFace, type DesktopActionResult } from './actions.ts'
import { sessionSwitchRows, type SessionSwitchRow } from './session-switch.ts'
import { PaletteOverlay, type PaletteOverlayInjected } from './PaletteOverlay.tsx'

/** The page-level event the palette overlay listens for (opened by Cmd+K). */
export const PALETTE_OPEN_EVENT = 'dsh-palette-open'

/**
 * Required services (cordis fiber inject). The action face reads the commands
 * remote (`remote.commands`) for permission-preset and the session/workspace
 * seams for switching and deep links; `remote.commands` is a nested property
 * and must be declared explicitly.
 */
export const inject = ['remote', 'remote.commands']

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** The command-palette open/close face (opened by the shell's Cmd+K). */
    desktopPalette: { open(): void }
  }
}

/**
 * Resolve the execution face from the connection and sessions/workspaces
 * services. Resolved lazily at action time (never at apply time) so the
 * action runner works whenever the services are up.
 * @param ctx - client context carrying `connection` and the service seams.
 * @returns the action face.
 */
function actionFace(ctx: ClientContext): DesktopActionFace {
  // connection/remote are provided by other packages, so their Context merges
  // are `any` here — the repo convention is an explicit cast (connection) or a
  // structural annotation (remote). sessions/workspaces are typed through the
  // runtime's Context merge and need none.
  const connection = ctx.get('connection') as ConnectionHandle | undefined
  if (connection === undefined) throw new Error('ui-desktop: connection service unavailable')
  const remote: { commands?: { execute(...args: unknown[]): Promise<{ ok: boolean; text?: string }> } } | undefined
    = ctx.get('remote')
  const commands = remote?.commands
  if (commands === undefined) throw new Error('ui-desktop: commands remote unavailable')
  const sessions = ctx.get('sessions')
  if (sessions === undefined) throw new Error('ui-desktop: sessions service unavailable')
  const workspaces = ctx.get('workspaces')
  if (workspaces === undefined) throw new Error('ui-desktop: workspaces service unavailable')
  // SessionListState satisfies SessionListLike structurally (extra row fields
  // and branded keys are assignable), so the snapshot feeds the derivation
  // directly.
  const list = (): readonly SessionSwitchRow[] => sessionSwitchRows(sessions.list.getSnapshot())
  return {
    api: connection.api,
    commands: {
      execute: (sessionId, line) => commands.execute(sessionId, line),
    },
    sessions: {
      list,
      open: (sessionId) => { sessions.open(sessionId as SessionId) },
      startSession: (workspaceId) => { workspaces.startSession(workspaceId as WorkspaceId | undefined) },
      createWorkspace: async ({ path }) => {
        const workspace = await workspaces.create({ path })
        return { workspaceId: workspace.workspaceId }
      },
    },
  }
}

/**
 * The session to address session-scoped actions: the store's current
 * selection first, then the first switch row (no sessions → undefined).
 * @param face - the action face.
 * @returns the session id, or undefined when none exists.
 */
function currentSessionId(face: DesktopActionFace): SessionId | undefined {
  const rows = face.sessions.list()
  return rows.find(row => row.current)?.sessionId ?? rows[0]?.sessionId
}

/** Build the palette's injected face at the root scope. */
function paletteInjected(scope: ClientContext): PaletteOverlayInjected {
  const face = actionFace(scope)
  return {
    // The palette is a frame-wide surface: its session-scoped actions (the
    // permission preset) address the store's current session, derived here
    // rather than injected from a conversation overlay seat.
    onExecute: (action: DesktopMenuAction): Promise<DesktopActionResult> =>
      runDesktopAction(action, face, currentSessionId(face)),
    sessions: () => face.sessions.list(),
  }
}

/**
 * Client plugin body: mount the menu-action listener, the palette opener
 * face, and the palette overlay.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  const bridge = (globalThis as { dshDesktop?: DesktopRendererBridge }).dshDesktop
  if (bridge === undefined) return
  ctx.provide('desktopPalette', {
    open: () => { window.dispatchEvent(new CustomEvent(PALETTE_OPEN_EVENT)) },
  })
  bridge.onMenuAction((action) => {
    if (action.kind === 'command-palette') {
      window.dispatchEvent(new CustomEvent(PALETTE_OPEN_EVENT))
      return
    }
    void runMenuAction(ctx, action)
  })
  ctx.inject(['slots'], (scope: ClientContext) => {
    // The palette rides the frame-wide overlay layer (shell.overlay), not a
    // conversation seat: it is a global command surface that must stay
    // reachable while the composer is replaced by a question/approval panel
    // or the conversation is otherwise occupied.
    scope.slots.inject('shell.overlay', () => scope.slots.register({
      name: 'shell.overlay',
      id: 'desktop-palette',
      order: 2,
      inject: (): PaletteOverlayInjected => paletteInjected(scope),
    }, PaletteOverlay))
  })
}

/** Handle one non-palette menu action. */
async function runMenuAction(ctx: ClientContext, action: DesktopMenuAction): Promise<void> {
  try {
    const face = actionFace(ctx)
    await runDesktopAction(action, face, currentSessionId(face))
  } catch (error) {
    console.error('[ui-desktop] menu action failed:', error)
  }
}
