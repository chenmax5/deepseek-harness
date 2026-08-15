/**
 * Structural terminal-api face: the subset of the `terminal.*` api domain the
 * panel drives, declared here so the client bundle keeps no value edge to the
 * connection or apiproxy packages (the wiring casts at the one injection
 * point). Response shapes mirror the wire contract.
 * @module @deepseek-ai/dsh-client-ui-terminal/terminal-face
 */

import type { SessionId } from '@deepseek-ai/dsh-client-runtime/client'

/** Wire PTY status union. */
export type TerminalStatusWire =
  | { readonly kind: 'running' }
  | { readonly kind: 'exited'; readonly exitCode: number | null; readonly signal: string | null }

/** One owner-visible terminal row. */
export interface TerminalSnapshotWire {
  readonly sessionId: string
  readonly name?: string
  readonly type: string
  readonly pid?: number
  readonly status: TerminalStatusWire
}

/** One unary call result (ok/error). */
export type FaceResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: { readonly message: string } }

/** The panel-facing terminal api surface (structural; the connection api satisfies it). */
export interface TerminalApiFace {
  open(
    payload: { sessionId: SessionId; type: string; name?: string; cwd?: string },
    signal?: AbortSignal,
  ): Promise<{ readonly result: FaceResult<TerminalSnapshotWire & { readonly motd: string }> }>
  readRaw(
    payload: { sessionId: SessionId; terminalId: string; offset: number },
    signal?: AbortSignal,
  ): Promise<{ readonly result: FaceResult<{
    readonly text: string
    readonly next: number
    readonly truncated: boolean
  }> }>
  write(
    payload: { sessionId: SessionId; terminalId: string; text: string },
    signal?: AbortSignal,
  ): Promise<{ readonly result: FaceResult<{ readonly delivered: true }> }>
  resize(
    payload: { sessionId: SessionId; terminalId: string; rows: number; cols: number },
    signal?: AbortSignal,
  ): Promise<{ readonly result: FaceResult<{ readonly rows: number; readonly cols: number }> }>
  close(
    payload: { sessionId: SessionId; terminalId: string },
    signal?: AbortSignal,
  ): Promise<{ readonly result: FaceResult<{ readonly sessionId: string; readonly outcome: string }> }>
  list(
    payload: { sessionId: SessionId },
    signal?: AbortSignal,
  ): Promise<{ readonly result: FaceResult<{ readonly items: readonly TerminalSnapshotWire[] }> }>
}
