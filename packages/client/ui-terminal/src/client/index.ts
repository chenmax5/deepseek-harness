/**
 * Browser terminal panel plugin: contributes one conversation view tab that
 * lists the session's persistent PTYs and renders the active one through
 * xterm.js, driven by the `terminal.*` api domain.
 * @module @deepseek-ai/dsh-client-ui-terminal/client
 */

import type { Context } from '@deepseek-ai/cordis'
import type { SessionId } from '@deepseek-ai/dsh-client-runtime/client'
// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@deepseek-ai/dsh-client-locale/client'
// Type-only: the 'conversation.view' SlotMap row (declared by the slot's
// owning package) must be in the program for the register call to type.
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { en, NS, zh, type TerminalKey } from './locales.ts'
import { TerminalPanel, type TerminalViewInjected } from './TerminalPanel.tsx'
import type { TerminalApiFace } from './terminal-face.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** The terminal panel copy. */
    terminal: TerminalKey
  }
}

/** Required services: the conversation slot and the locale registry. */
export const inject = ['slots', 'locale']

/**
 * Client plugin body: register the terminal view tab. The registration rides
 * the slot service's effect wrapper, so plugin unload removes the tab.
 * @param ctx - client root context.
 */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-terminal: dictionaries')
  const t = ctx.locale.bind(NS)
  ctx.slots.inject('conversation.view', () => ctx.slots.register({
    name: 'conversation.view',
    id: 'terminal',
    order: 20,
    locale: NS,
    label: () => t('view.terminal'),
    inject: (sessionId: SessionId): TerminalViewInjected => {
      const connection = ctx.get('connection') as
        | {
          api: {
            terminal: TerminalApiFace
            host: { openTerminal(payload: { sessionId: SessionId }): Promise<{ result: { ok: boolean; error?: { message: string } } }> }
          }
        }
        | undefined
      if (connection === undefined) {
        throw new Error('ui-terminal: connection service unavailable')
      }
      return {
        api: connection.api.terminal,
        sessionId,
        // The OS terminal at the session project cwd: the privileged
        // host.openTerminal resolves the path host-side, so no directory
        // crosses the wire. Failures surface on the panel's error line.
        openSystemTerminal: async () => {
          const response = await connection.api.host.openTerminal({ sessionId })
          if (!response.result.ok) {
            throw new Error(response.result.error?.message ?? 'host.openTerminal failed')
          }
        },
      }
    },
  }, TerminalPanel))
}
