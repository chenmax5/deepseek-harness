/**
 * host domain contract. No protocol version: client and host ship
 * together; introduce protocolVersion only when an independently released client appears.
 */

import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { RpcRequest, RpcResponse } from './rpc.ts'

/** One directory row of a listing: a child entry or a breadcrumb ancestor. */
export interface DirectoryEntry {
  /** Base name shown in a browser row (a root crumb carries its full path). */
  name: string
  /** Absolute host path — the client never joins path segments itself. */
  path: string
  /** Hidden by the host platform's convention (dot-prefixed on POSIX); the client owns whether to show it. */
  hidden: boolean
}

/** host.listDirectory response value: one directory level plus its ancestry. */
export interface DirectoryListing {
  /** Absolute path of the listed directory. */
  path: string
  /** The host account's home directory (breadcrumb "Home" rooting). */
  home: string
  /**
   * Ancestor chain from the filesystem root to the listed directory
   * inclusive; every crumb is a jump target (crumb `hidden` is always false).
   */
  crumbs: DirectoryEntry[]
  /** Direct child directories, name-sorted; symlinks to directories included. */
  entries: DirectoryEntry[]
  /** True when the backend cut `entries` at its complete-result bound (the name-sorted tail is absent). */
  truncated: boolean
}

/** Host-level unary methods. */
export interface HostApi {  /**
   * One-shot host snapshot. Empty payload uses the literal `{}` (extend in place when fields arrive).
   * version = the host app's (apps/cli) package.json version; cwd = the host process working
   * directory (root for session persistence and tool execution); provider/model = the defaults
   * applied when a new agent doesn't specify them explicitly, absent when the host configures
   * no explicit default (the adapter falls back internally);
   * attachedSessions = count of currently attached sessions (those with a live agent);
   * canOpenPath = whether this deployment can hand a path to a user-visible native desktop.
   */
  describe(request: RpcRequest<{}>): Promise<RpcResponse<{
    version: string
    cwd: string
    provider?: string
    model?: string
    attachedSessions: number
    canOpenPath: boolean
  }>>

  /**
   * Open the operating system's single-directory picker; cancellation returns
   * null. Only served under the `native` capability.
   */
  pickDirectory(
    request: RpcRequest<{}>,
    signal: AbortSignal,
  ): Promise<RpcResponse<{ path: string | null }>>

  /**
   * List one directory level for the in-app browser; an absent path lists the
   * host account's home directory. Only served under the `browse` capability;
   * unreadable or missing targets fail with `directory-unreadable`. The
   * carrier's request signal follows the caller, stopping the backend's scan
   * on disconnect or timeout.
   */
  listDirectory(
    request: RpcRequest<{ path?: string }>,
    signal: AbortSignal,
  ): Promise<RpcResponse<DirectoryListing>>

  /**
   * Create one child directory under an existing parent (the browser's
   * "New folder"). Only served under the `browse` capability; an existing
   * child fails with `directory-exists`, every other filesystem failure with
   * `directory-create-failed`.
   */
  createDirectory(
    request: RpcRequest<{ path: string; name: string }>,
  ): Promise<RpcResponse<{ path: string }>>

  /**
   * Open a filesystem path with the operating system's default application
   * (Finder / Explorer / xdg-open hand-off). The browser carrier's
   * prefix-wide trust fence covers this privileged method like every other
   * `/api` request.
   */
  openPath(
    request: RpcRequest<{ path: string }>,
    signal: AbortSignal,
  ): Promise<RpcResponse<{ opened: true }>>

  /**
   * Open a visible native terminal at one session's project cwd, like an
   * IDE's "open in external terminal": Windows Terminal (falling back to a
   * visible PowerShell), Terminal.app on macOS, x-terminal-emulator on
   * desktop Linux. The session id resolves host-side to the recorded header
   * cwd, so no path crosses the wire. Privileged (loopback-pinned) like
   * `host.openPath`.
   */
  openTerminal(
    request: RpcRequest<{ sessionId: SessionId }>,
    signal: AbortSignal,
  ): Promise<RpcResponse<{ opened: true }>>

  /**
   * Apply or revert one diff hunk the write/edit tools emitted, on the file
   * it already touched. This is the diff-review write path: the operator's
   * explicit accept/reject in the UI is the authorization, so the host
   * mutates the file directly (the same atomic provider machinery the tools
   * use) instead of re-entering the approval waterfall. The hunk's path
   * resolves against the session's workspace cwd, exactly like the tool call
   * that produced it. Only served when the composed profile mounts the
   * `fsPatch` service; otherwise the `patch-unavailable` error is returned.
   */
  applyPatch(
    request: RpcRequest<PatchApplyRequest>,
    signal: AbortSignal,
  ): Promise<RpcResponse<{ path: string }>>

  /**
   * Search one workspace root for file/directory candidates by name and
   * relative path (the codebase `@` reference feed). The walk is bounded —
   * a result limit plus an examined-entry cap — and honors gitignore-
   * approximate skip rules (VCS metadata, node_modules). Only served when
   * the composed profile mounts the `fsSearch` service; otherwise the
   * `search-unavailable` error is returned. The carrier's request signal
   * follows the caller, stopping the walk on query change or disconnect.
   */
  search(
    request: RpcRequest<HostSearchRequest>,
    signal: AbortSignal,
  ): Promise<RpcResponse<HostSearchResultWire>>

  /**
   * Read one file's full text (the built-in editor's open path). The path
   * resolves against the optional `cwd` exactly like the tools. Only served
   * when the composed profile mounts the `fsFiles` service; otherwise the
   * `file-unavailable` error is returned.
   */
  readFile(
    request: RpcRequest<HostFileRequest>,
    signal: AbortSignal,
  ): Promise<RpcResponse<{ path: string; content: string }>>

  /**
   * Write one file's full text (the built-in editor's Save). The operator's
   * explicit Save is the authorization, so the host writes directly through
   * the same atomic provider machinery the tools use — no re-entry into the
   * approval waterfall. Only served when the composed profile mounts the
   * `fsFiles` service; otherwise the `file-unavailable` error is returned.
   */
  writeFile(
    request: RpcRequest<HostWriteFileRequest>,
    signal: AbortSignal,
  ): Promise<RpcResponse<{ path: string }>>

  /**
   * Toggle one session's staged-write mode: appends the durable
   * `tools/staged-writes` session event that the write/edit/str_replace_editor
   * tools fold at execute time. Only served when the composed profile mounts
   * the `fsStage` service; otherwise the `staged-unavailable` error is
   * returned.
   */
  setStagedWrites(
    request: RpcRequest<{ sessionId: SessionId; enabled: boolean }>,
  ): Promise<RpcResponse<{ enabled: boolean }>>

  /**
   * List one directory level (files and directories) for the built-in
   * editor's file tree. The path resolves against the optional `cwd` exactly
   * like the tools. Only served when the composed profile mounts the
   * `fsFiles` service; otherwise the `file-unavailable` error is returned.
   */
  listFiles(
    request: RpcRequest<HostFileRequest>,
    signal: AbortSignal,
  ): Promise<RpcResponse<HostListFilesResultWire>>
}

/**
 * One diff hunk as the write/edit tools emit it on their `card:'diff'` views:
 * the literal content before and after the change for one file.
 */
export interface PatchHunk {
  /**
   * Tool-facing path (the raw tool argument); relative paths resolve against
   * the session's workspace cwd when the patch is applied.
   */
  path: string
  /** Literal content BEFORE the change; null means the change created the file. */
  oldText: string | null
  /** Literal content AFTER the change. */
  newText: string
}

/**
 * host.applyPatch request payload. `apply` replaces `oldText` with `newText`
 * (creating the file when `oldText` is null — the staged-mode forward path);
 * `revert` is the inverse, restoring `oldText` over `newText` (the
 * diff-review reject path; created-file hunks are not revertible in v1).
 */
export interface PatchApplyRequest {
  /** The session whose workspace resolves the hunk's path. */
  sessionId: SessionId
  /** The hunk to apply or revert, verbatim from the tool view. */
  hunk: PatchHunk
  direction: 'apply' | 'revert'
}

/** host.search request payload. */
export interface HostSearchRequest {
  /** Absolute workspace root; every returned path stays inside it. */
  root: string
  /** Case-insensitive substring filter over basename and slash-relative path. */
  query: string
  /** Result cap; the host stops the walk once this many matches are collected. */
  limit?: number
}

/** Entry kind of one search hit. */
export type HostSearchEntryType = 'file' | 'directory'

/** One host.search result row. */
export interface HostSearchEntryWire {
  /** Absolute host path (the client never joins path segments itself). */
  path: string
  /** Base name shown in a candidate row. */
  name: string
  /** Entry kind. */
  type: HostSearchEntryType
  /** Path relative to the search root, forward-slash separated. */
  relative: string
}

/** host.search response value: the bounded hit list plus the cut flag. */
export interface HostSearchResultWire {
  items: HostSearchEntryWire[]
  /** True when the result limit or the examined-entry cap cut the walk short. */
  truncated: boolean
}

/** One file-addressed request (relative paths resolve against the optional cwd). */
export interface HostFileRequest {
  /** Tool-facing path; relative paths resolve against `cwd` when given. */
  path: string
  /** Optional resolution base (usually the session workspace root). */
  cwd?: string
}

/** host.writeFile request payload. */
export interface HostWriteFileRequest extends HostFileRequest {
  /** Full new file text. */
  content: string
}

/** One host.listFiles result row (files and directories). */
export interface HostListFilesEntryWire {
  /** Base name shown in a tree row. */
  name: string
  /** Absolute host path (the client never joins path segments itself). */
  path: string
  /** Entry kind. */
  type: 'file' | 'directory'
  /** Hidden by the host platform's convention (dot-prefixed on POSIX). */
  hidden: boolean
}

/** host.listFiles response value: one directory level plus the listed path. */
export interface HostListFilesResultWire {
  /** Absolute path of the listed directory. */
  path: string
  entries: HostListFilesEntryWire[]
  truncated: boolean
}
