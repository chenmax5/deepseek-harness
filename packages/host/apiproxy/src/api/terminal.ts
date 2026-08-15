/**
 * terminal domain contract: the UI-facing persistent-PTY surface. The
 * model-facing tools (tool-terminal) reach the same registry through the tool
 * execution context; this face serves the desktop/web terminal panel, whose
 * owner is the session's live agent (so lifecycle rides session teardown) but
 * whose vocabulary is UI-shaped: open/read/send/signal/close/list with wire
 * ids as plain strings.
 */

import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { RpcRequest, RpcResponse } from './rpc.ts'

/** Top-level PTY process status, mirroring the terminal service's union. */
export type TerminalStatusWire =
  | { readonly kind: 'running' }
  | { readonly kind: 'exited'; readonly exitCode: number | null; readonly signal: string | null }

/** One owner-visible terminal row (the service snapshot, wire-projected). */
export interface TerminalSnapshotWire {
  /** Registry-minted PTY identity; opaque to the client. */
  sessionId: string
  /** Optional display name. */
  name?: string
  /** Backend type that created the session. */
  type: string
  /** Top-level process id when the backend has one. */
  pid?: number
  /** Current top-level process status. */
  status: TerminalStatusWire
}

/** terminal.open request payload. */
export interface TerminalOpenRequest {
  /** The session whose live agent owns the new terminal. */
  sessionId: SessionId
  /** Registered backend type (usually `shell`). */
  type: string
  /** Optional display name. */
  name?: string
  /** Optional initial working directory; defaults to the session workspace root. */
  cwd?: string
}

/** terminal.open response value: the published snapshot plus startup output. */
export interface TerminalOpenResultWire extends TerminalSnapshotWire {
  /** Bounded startup output captured before publication. */
  motd: string
}

/** One terminal-addressed request (the panel owns the id strings). */
export interface TerminalIdRequest {
  sessionId: SessionId
  /** The terminal session id returned by open/list. */
  terminalId: string
}

/** terminal.read request payload. */
export interface TerminalReadRequestWire extends TerminalIdRequest {
  /** Offset from the newest retained line. */
  offset?: number
  /** Requested line count; backend caps apply. */
  count?: number
}

/** terminal.read response value: one bounded scrollback page. */
export interface TerminalReadResultWire {
  /** Retained text in chronological order. */
  text: string
  /** Number of lines currently retained. */
  totalLines: number
  /** Inclusive newest-relative offset of the first returned line. */
  lineBegin: number
  /** Exclusive newest-relative offset after the returned page. */
  lineEnd: number
  /** Whether older retained output or the requested result exceeded a bound. */
  truncated: boolean
}

/** terminal.send request payload. */
export interface TerminalSendRequestWire extends TerminalIdRequest {
  /** UTF-8 text to write. */
  text: string
  /** Whether to submit Enter after the text (default true). */
  submit?: boolean
}

/** terminal.write request payload (interactive panel input, no settle wait). */
export interface TerminalWriteRequestWire extends TerminalIdRequest {
  /** Raw input bytes to deliver. */
  text: string
}

/** terminal.readRaw request payload: the interactive raw-output tail poll. */
export interface TerminalReadRawRequestWire extends TerminalIdRequest {
  /** Absolute byte offset the panel already rendered. */
  offset: number
}

/** terminal.readRaw response value: the raw delta and the new total offset. */
export interface TerminalReadRawResultWire {
  /** Raw bytes since the requested offset (escape sequences intact). */
  text: string
  /** New total byte offset; equals `offset + text.length` when nothing was pruned. */
  next: number
  /** True when the requested offset predates the retained tail and `text` restarts it. */
  truncated: boolean
}

/** terminal.resize request payload. */
export interface TerminalResizeRequestWire extends TerminalIdRequest {
  /** New viewport height in rows. */
  rows: number
  /** New viewport width in columns. */
  cols: number
}

/** terminal.resize response value: the applied viewport dimensions. */
export interface TerminalResizeResultWire {
  rows: number
  cols: number
}

/** terminal.send response value: the settled send's viewport and wait reason. */
export interface TerminalSendResultWire {
  /** The session's terminal identity. */
  sessionId: string
  /** Bounded rendered terminal delta remaining at settlement. */
  viewport: string
  /** Why the wait returned (`stdin_read` at the prompt, `inferred_idle`, `timeout`, or `session_exit`). */
  waitReason: 'stdin_read' | 'inferred_idle' | 'timeout' | 'session_exit'
  /** Top-level session status observed at settlement. */
  sessionStatus: TerminalStatusWire
}

/** terminal.signal request payload. */
export interface TerminalSignalRequestWire extends TerminalIdRequest {
  /** Allowed POSIX signal for the foreground process group. */
  signal: 'SIGINT' | 'SIGTERM' | 'SIGKILL' | 'SIGTSTP' | 'SIGHUP'
}

/** The terminal-domain unary methods (the `terminal.*` map keys). */
export interface TerminalsApi {
  /** Create one session-owned persistent PTY (the panel's primary tab). */
  open(request: RpcRequest<TerminalOpenRequest>, signal: AbortSignal): Promise<RpcResponse<TerminalOpenResultWire>>
  /** Read one bounded scrollback page without sending input. */
  read(request: RpcRequest<TerminalReadRequestWire>, signal: AbortSignal): Promise<RpcResponse<TerminalReadResultWire>>
  /** Read the interactive raw-output tail (escape sequences intact). */
  readRaw(request: RpcRequest<TerminalReadRawRequestWire>, signal: AbortSignal): Promise<RpcResponse<TerminalReadRawResultWire>>
  /** Write text to a terminal and wait for the operation's settle (prompt / silence / timeout / exit). */
  send(request: RpcRequest<TerminalSendRequestWire>, signal: AbortSignal): Promise<RpcResponse<TerminalSendResultWire>>
  /** Write raw input without waiting for a settle (interactive panel keystrokes). */
  write(request: RpcRequest<TerminalWriteRequestWire>, signal: AbortSignal): Promise<RpcResponse<{ delivered: true }>>
  /** Resize one session-owned PTY viewport. */
  resize(request: RpcRequest<TerminalResizeRequestWire>, signal: AbortSignal): Promise<RpcResponse<TerminalResizeResultWire>>
  /** Deliver an allowed signal to the verified foreground process group. */
  signal(request: RpcRequest<TerminalSignalRequestWire>, signal: AbortSignal): Promise<RpcResponse<{ delivered: true; targetPgid: number }>>
  /** Close one terminal and wait until its captured process tree is gone. */
  close(request: RpcRequest<TerminalIdRequest>, signal: AbortSignal): Promise<RpcResponse<{ sessionId: string; outcome: 'closed' | 'already-closing' }>>
  /** List the session's live terminals. */
  list(request: RpcRequest<{ sessionId: SessionId }>, signal: AbortSignal): Promise<RpcResponse<{ items: TerminalSnapshotWire[] }>>
}
