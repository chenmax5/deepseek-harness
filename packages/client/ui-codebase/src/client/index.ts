/**
 * Codebase reference plugin, browser half: registers the '@' source
 * `codebase` — file/directory candidates from `host.search` over the session's
 * workspace root (the session list's cwd canon), so the menu shows what the
 * model could reference without the client ever reading file contents. Pick
 * inserts a reference chip whose model serialization is `<file>rel/path</file>`
 * — the injected context form the host agent can resolve back to a path.
 * The candidate roll is cached per session for synchronous chip decoration and
 * invalidated whenever the session list changes (workspace switch).
 */

import type { ClientContext, SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import type {
  ClientSessionContext, InputTriggerServiceContract, InputTriggerSource,
} from '@deepseek-ai/dsh-client-ui-input-trigger/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import { en, NS, zh, type CodebaseKey } from './locales.ts'
import type { HostSearchApiFace } from './codebase-face.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Codebase reference copy. */
    'codebase': CodebaseKey
  }
}

/** Required services: the trigger pipeline, the session list (cwd canon), and the locale registry. */
export const inject = ['inputTriggers', 'sessions', 'locale']

/** Result cap per candidate fetch (the host walks with its own examined bound too). */
const CANDIDATE_LIMIT = 25

/**
 * Client plugin body: register the '@' codebase source over the session's
 * workspace root.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-codebase: dictionaries')
  const t = ctx.locale.bind(NS)
  const sessions = ctx.sessions
  // Per-session match cache for synchronous chip decoration; a session-list
  // change (workspace switch) invalidates the whole roll.
  const lexiconCache = new Map<SessionId, readonly string[]>()
  // The api client arrives through the single structural injection point, so
  // this bundle keeps no value edge to the connection package.
  const connection = ctx.get('connection') as
    | { api: { host: { search: HostSearchApiFace['search'] } } }
    | undefined
  const api = connection?.api.host

  const workspaceRoot = (session: ClientSessionContext): string | undefined =>
    sessions.list.getSnapshot().byId[session.sessionId]?.cwd

  const source: InputTriggerSource = {
    trigger: '@',
    name: 'codebase',
    order: 10,
    async candidates(session, { query, signal }) {
      const root = workspaceRoot(session)
      if (root === undefined || api === undefined) return []
      const response = await api.search({ root, query, limit: CANDIDATE_LIMIT }, signal)
      if (!response.result.ok) return []
      const items = response.result.value.items
      lexiconCache.set(session.sessionId, items.map(item => item.relative))
      return items.map(item => ({
        name: item.relative,
        description: item.type === 'directory' ? t('entry.directory') : t('entry.file'),
      }))
    },
    lexicon(session) {
      // The roll is the last search's matches; undefined = nothing warm yet —
      // no decoration, never a fetch from the synchronous render path.
      return lexiconCache.get(session.sessionId)
    },
    subscribeLexicon(session, listener) {
      // The roll derives from the session list (cwd canon) plus the last
      // search; any list change (workspace switch, session open) invalidates.
      return sessions.list.subscribe(() => {
        lexiconCache.delete(session.sessionId)
        listener()
      })
    },
    onPick({ candidate }) {
      const ref = candidate.name
      return {
        insert: {
          source: 'codebase',
          ref,
          label: ref,
          clipboardText: ref,
        },
      }
    },
    codec: {
      clipboardText: ref => ref,
      // The model form is the explicit injected-context tag; serialization
      // failure blocks the send (never a silent downgrade to the clipboard).
      serialize: ref => Promise.resolve(`<file>${ref}</file>`),
    },
  }
  const inputTriggers = ctx.get('inputTriggers') as InputTriggerServiceContract
  ctx.effect(() => inputTriggers.registerSource(source), 'ui-codebase: @ source')
}
