/**
 * Built-in file editor plugin, browser half: registers the `editor`
 * conversation view tab — a file tree plus a CodeMirror 6 editing surface
 * driven by the `host.readFile`/`writeFile`/`listFiles` api domain. The
 * operator's explicit Save is the authorization, matching the direct-write
 * discipline of the diff-review path.
 */

import type { Context } from '@deepseek-ai/cordis'
import type { SessionId } from '@deepseek-ai/dsh-client-runtime/client'
// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@deepseek-ai/dsh-client-locale/client'
// Type-only: the 'conversation.view' SlotMap row (declared by the slot's
// owning package) must be in the program for the register call to type.
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { en, NS, zh, type EditorKey } from './locales.ts'
import { FileEditor, type FileEditorInjected } from './FileEditor.tsx'
import type { EditorFilesApiFace } from './editor-face.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** The file editor copy. */
    editor: EditorKey
  }
}

/** Required services: the conversation slot and the locale registry. */
export const inject = ['slots', 'locale']

/**
 * Client plugin body: register the editor view tab. The registration rides
 * the slot service's effect wrapper, so plugin unload removes the tab.
 * @param ctx - client root context.
 */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-editor: dictionaries')
  const t = ctx.locale.bind(NS)
  ctx.slots.inject('conversation.view', () => ctx.slots.register({
    name: 'conversation.view',
    id: 'editor',
    order: 25,
    locale: NS,
    label: () => t('view.editor'),
    inject: (_sessionId: SessionId): FileEditorInjected => {
      const connection = ctx.get('connection') as
        | { api: { host: EditorFilesApiFace } }
        | undefined
      if (connection === undefined) {
        throw new Error('ui-editor: connection service unavailable')
      }
      return { api: connection.api.host }
    },
  }, FileEditor))
}
