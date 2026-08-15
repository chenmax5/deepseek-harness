/**
 * Structural host-search api face: the subset of the `host.search` wire
 * method the codebase source drives, declared here so the client bundle keeps
 * no value edge to the connection or apiproxy packages (the wiring casts at
 * the one injection point). Response shapes mirror the wire contract.
 * @module @deepseek-ai/dsh-client-ui-codebase/codebase-face
 */

/** Entry kind of one search hit. */
export type HostSearchEntryType = 'file' | 'directory'

/** One host.search result row. */
export interface HostSearchEntryWire {
  readonly path: string
  readonly name: string
  readonly type: HostSearchEntryType
  readonly relative: string
}

/** One unary call result (ok/error). */
export type FaceResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: { readonly message: string } }

/** The panel-facing host.search api surface (structural; the connection api satisfies it). */
export interface HostSearchApiFace {
  search(
    payload: { root: string; query: string; limit?: number },
    signal?: AbortSignal,
  ): Promise<{ readonly result: FaceResult<{ readonly items: readonly HostSearchEntryWire[]; readonly truncated: boolean }> }>
}
