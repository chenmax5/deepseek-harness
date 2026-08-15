/**
 * Structural host file-content api face: the subset of the
 * `host.readFile`/`writeFile`/`listFiles` wire methods the editor drives,
 * declared here so the client bundle keeps no value edge to the connection or
 * apiproxy packages (the wiring casts at the one injection point). Response
 * shapes mirror the wire contract.
 * @module @deepseek-ai/dsh-client-ui-editor/editor-face
 */

/** One directory-listing row (files and directories). */
export interface EditorListEntryWire {
  readonly name: string
  readonly path: string
  readonly type: 'file' | 'directory'
  readonly hidden: boolean
}

/** One unary call result (ok/error). */
export type FaceResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: { readonly message: string } }

/** The editor-facing host file-content api surface (structural; the connection api satisfies it). */
export interface EditorFilesApiFace {
  readFile(
    payload: { path: string; cwd?: string },
    signal?: AbortSignal,
  ): Promise<{ readonly result: FaceResult<{ readonly path: string; readonly content: string }> }>
  writeFile(
    payload: { path: string; cwd?: string; content: string },
    signal?: AbortSignal,
  ): Promise<{ readonly result: FaceResult<{ readonly path: string }> }>
  listFiles(
    payload: { path: string; cwd?: string },
    signal?: AbortSignal,
  ): Promise<{ readonly result: FaceResult<{
    readonly path: string
    readonly entries: readonly EditorListEntryWire[]
    readonly truncated: boolean
  }> }>
}
