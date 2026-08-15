/**
 * Host process lifecycle for the desktop shell: spawn `dsh --profile desktop`
 * as an independent Node process (DR-2: crash isolation and a Node version the
 * harness engines accept, decoupled from Electron's bundled Node), own the
 * ready handshake, correlate request/response messages, forward downlink
 * frames, and restart with backoff when the host dies.
 *
 * The process runs the dsh CLI's built bin with stdio ipc; the connection
 * package's desktop transport (transport: desktop) answers the messages
 * defined in `@deepseek-ai/dsh-host-apiproxy/api/desktop`.
 * @module @deepseek-ai/dsh-desktop/host-process
 */

import { fork, type ChildProcess, type ForkOptions } from 'node:child_process'
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
import stripAnsi from 'strip-ansi-cjs'
import type {
  DesktopHostMessage, DesktopMainMessage, DesktopRequestMethod, DesktopStreamName,
} from '@deepseek-ai/dsh-host-apiproxy/api/desktop'
import { runDesktopAction, type DesktopActions } from './desktop-actions.ts'
import { appendLog } from './logs.ts'

/** The desktop profile the spawned CLI boots. */
const DESKTOP_PROFILE = 'desktop'
/** Override for the Node binary that runs the host (packaging may point at a bundled runtime). */
const HOST_NODE_ENV = 'DSH_HOST_NODE'

/** Backoff for host restarts (mirrors the renderer's reconnect tunables). */
const BACKOFF_BASE_MS = 500
const BACKOFF_MAX_MS = 10_000
/** Unary request deadline: an unanswered api request must not hang the renderer. */
const REQUEST_TIMEOUT_MS = 30_000

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/** One in-flight main→host request awaiting its correlated response. */
interface PendingRequest {
  resolve(value: { status: number; body: string }): void
  reject(error: Error): void
}

/** Fork accepts the spawn option `windowsHide`, which the ForkOptions type omits (@types/node gap). */
type HostForkOptions = ForkOptions & { windowsHide: boolean }

/**
 * Child-process options for the host: ipc stdio plus a hidden console on
 * Windows — the packaged GUI app must never show a node terminal window.
 * @param execPath - the Node binary that runs the host (DSH_HOST_NODE).
 * @returns the fork options.
 */
export function hostForkOptions(execPath: string): HostForkOptions {
  return {
    execPath,
    // The host's stderr is piped so the shell can persist it to the host
    // log (diagnostic material); stdout stays inherited for the dev console.
    // windowsHide keeps the console-subsystem node child from popping a
    // visible terminal window when the packaged GUI app spawns it.
    stdio: ['inherit', 'inherit', 'pipe', 'ipc'],
    windowsHide: true,
  }
}

/**
 * The desktop-profile host: a `dsh --profile desktop` child process plus the
 * IPC protocol state (ready handshake, request correlation, downlink fan-out).
 */
export class HostProcess {
  private child: ChildProcess | null = null
  private readyResolve: (() => void) | undefined
  private readyPromise: Promise<void>
  private readonly pending = new Map<string, PendingRequest>()
  private readonly bootWaiters: Array<(graph: unknown) => void> = []
  private readonly bundleWaiters = new Map<string, (body: string | null) => void>()
  private readonly downlinkSubscribers = new Map<DesktopStreamName, Set<(body: unknown) => void>>()
  private readonly closedListeners = new Set<() => void>()
  private bootGraph: unknown
  private exiting = false
  private attempt = 0

  constructor(
    private readonly actions: DesktopActions,
    private readonly logDir: string,
  ) {
    this.readyPromise = new Promise<void>((resolve) => { this.readyResolve = resolve })
  }

  /** Resolves when the host reports ready (Loader tree settled). */
  get ready(): Promise<void> {
    return this.readyPromise
  }

  /** Start the host and the restart loop. */
  start(): void {
    if (this.child !== null) return
    this.spawn()
  }

  /** Stop the host for good (app quit); no restart follows. */
  stop(): void {
    this.exiting = true
    this.terminate()
  }

  /** Restart the host now: terminate the current child so its exit handler respawns. */
  restartHost(): void {
    this.exiting = false
    this.attempt = 0
    this.terminate()
  }

  /**
   * Run one client→server full form through the host gateway, waiting for the
   * host to become ready on the first call.
   * @param body - the raw `ClientRequest` full form.
   * @returns the gateway's status and raw response text.
   */
  async apiRequest(body: unknown): Promise<{ status: number; body: string }> {
    await this.ready
    return this.request({ type: 'api', id: randomUUID(), body })
  }

  /** Pull the composed boot graph for `__DSH_BOOT__` injection (cached per host generation). */
  async fetchBootGraph(): Promise<unknown> {
    if (this.bootGraph !== undefined) return this.bootGraph
    await this.ready
    const graph = await new Promise<unknown>((resolve) => {
      this.bootWaiters.push(resolve)
      this.sendOrQueue({ type: 'boot' })
    })
    this.bootGraph = graph
    return graph
  }

  /**
   * Pull one client bundle (or its source map) as base64 text.
   * @param id - the client entry id (package name).
   * @param map - whether the source map is wanted.
   * @returns the base64 source, or null when the bundle is unknown or unreadable.
   */
  async bundle(id: string, map: boolean): Promise<string | null> {
    await this.ready
    return new Promise<string | null>((resolve) => {
      this.bundleWaiters.set(`${map ? 'map:' : ''}${id}`, resolve)
      this.sendOrQueue({ type: 'bundle', id, ...map ? { map: true } : {} })
    })
  }

  /** Subscribe to one downlink stream's frames (each `frame` message). */
  subscribe(stream: DesktopStreamName, onFrame: (body: unknown) => void): () => void {
    let set = this.downlinkSubscribers.get(stream)
    if (set === undefined) {
      set = new Set()
      this.downlinkSubscribers.set(stream, set)
      this.sendOrQueue({ type: 'subscribe', stream })
    }
    set.add(onFrame)
    return () => {
      const current = this.downlinkSubscribers.get(stream)
      if (current === undefined) return
      current.delete(onFrame)
      if (current.size === 0) {
        this.downlinkSubscribers.delete(stream)
        this.sendOrQueue({ type: 'unsubscribe', stream })
      }
    }
  }

  /** Register a host-channel-closed notification (host exit or restart). */
  onClosed(callback: () => void): () => void {
    this.closedListeners.add(callback)
    return () => { this.closedListeners.delete(callback) }
  }

  private spawn(): void {
    const modulePath = createRequire(import.meta.url).resolve('@deepseek-ai/dsh/lib/bin.js')
    const child = fork(
      modulePath,
      ['--profile', DESKTOP_PROFILE],
      hostForkOptions(process.env[HOST_NODE_ENV] ?? 'node'),
    )
    this.child = child
    this.attempt += 1
    // Tee the host's stderr: to the shell log (bounded rotation) and to this
    // process's stderr so a dev terminal still sees it live. The persisted
    // lines are ANSI-stripped — the host CLI may colorize stderr, and escape
    // codes would pollute the log and the diagnostic bundle.
    child.stderr?.on('data', (chunk: Buffer | string) => {
      const text = chunk.toString()
      for (const line of text.split(/\r?\n/)) {
        if (line.length === 0) continue
        appendLog(this.logDir, 'desktop-host.log', stripAnsi(line))
      }
      process.stderr.write(text)
    })
    child.on('message', (message: DesktopHostMessage) => { this.handleHostMessage(message) })
    child.on('exit', (code, signal) => {
      if (this.child !== child) return
      this.child = null
      this.bootGraph = undefined
      this.readyResolve = undefined
      this.failAllPending(new Error(`dsh host exited (${String(code ?? signal ?? 'unknown')})`))
      this.rejectAllWaiters()
      this.notifyClosed()
      if (this.exiting) return
      void this.restart()
    })
    child.on('error', (error) => {
      // Spawn failure (missing node, unreadable bin): surface loudly.
      console.error(`[desktop] failed to start the dsh host: ${String(error)}`)
      this.failAllPending(error)
      this.notifyClosed()
      if (!this.exiting) void this.restart()
    })
  }

  private async restart(): Promise<void> {
    const delay = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, this.attempt - 1))
    await sleep(delay / 2 + Math.random() * (delay / 2))
    if (this.exiting || this.child !== null) return
    this.spawn()
  }

  private terminate(): void {
    if (this.child === null) return
    // SIGTERM is the dsh process-shutdown contract: the tree disposes cleanly and exits 0.
    this.child.kill('SIGTERM')
  }

  private handleHostMessage(message: DesktopHostMessage): void {
    switch (message.type) {
      case 'ready':
        this.readyResolve?.()
        // Re-assert every active subscription: a subscribe sent while the
        // previous child was down was dropped, and the renderer's reconnect
        // generation expects frames on the new host.
        for (const stream of this.downlinkSubscribers.keys()) {
          this.sendOrQueue({ type: 'subscribe', stream })
        }
        break
      case 'frame': {
        const subscribers = this.downlinkSubscribers.get(message.stream)
        if (subscribers === undefined) return
        for (const subscriber of [...subscribers]) {
          try {
            subscriber(message.body)
          } catch (error) {
            console.error('[desktop] downlink subscriber threw:', error)
          }
        }
        break
      }
      case 'api:response': {
        const waiter = this.pending.get(message.id)
        if (waiter === undefined) return
        this.pending.delete(message.id)
        waiter.resolve({ status: message.status, body: message.body })
        break
      }
      case 'boot:response': {
        const waiters = this.bootWaiters.splice(0)
        for (const resolve of waiters) resolve(message.body)
        break
      }
      case 'bundle:response': {
        const key = `${message.map ? 'map:' : ''}${message.id}`
        const waiter = this.bundleWaiters.get(key)
        if (waiter === undefined) return
        this.bundleWaiters.delete(key)
        waiter(message.body)
        break
      }
      case 'desktop:request':
        void this.handleDesktopRequest(message.id, message.method, message.payload)
        break
      case 'error': {
        const waiter = this.pending.get(message.id)
        if (waiter === undefined) return
        this.pending.delete(message.id)
        waiter.reject(new Error(`dsh host: ${message.message}`))
        break
      }
    }
  }

  /** Run one host-initiated native action and echo the outcome back. */
  private async handleDesktopRequest(id: string, method: DesktopRequestMethod, payload: unknown): Promise<void> {
    try {
      const value = await runDesktopAction(method, payload, this.actions)
      this.sendOrQueue({ type: 'desktop:response', id, ok: true, value })
    } catch (error) {
      this.sendOrQueue({
        type: 'desktop:response',
        id,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  private sendOrQueue(message: DesktopMainMessage): void {
    if (this.child?.connected === true) this.child.send(message)
    // Before the child is connected the message is dropped: the host is not up
    // yet and every caller awaits `ready` first (subscribe is the exception —
    // ConnectionController re-subscribes per generation, so a dropped early
    // subscribe is harmless).
  }

  private request(message: Extract<DesktopMainMessage, { type: 'api' }>): Promise<{ status: number; body: string }> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(message.id)
        reject(new Error('dsh host: api request timed out'))
      }, REQUEST_TIMEOUT_MS)
      this.pending.set(message.id, {
        resolve: (value) => {
          clearTimeout(timer)
          resolve(value)
        },
        reject: (error) => {
          clearTimeout(timer)
          reject(error)
        },
      })
      this.sendOrQueue(message)
    })
  }

  private failAllPending(error: Error): void {
    for (const [id, waiter] of this.pending) {
      this.pending.delete(id)
      waiter.reject(error)
    }
  }

  private rejectAllWaiters(): void {
    const waiters = this.bootWaiters.splice(0)
    for (const resolve of waiters) resolve(undefined)
    for (const [key, resolve] of this.bundleWaiters) {
      this.bundleWaiters.delete(key)
      resolve(null)
    }
    // A new generation needs a fresh ready handshake.
    this.readyPromise = new Promise<void>((resolve) => { this.readyResolve = resolve })
  }

  private notifyClosed(): void {
    for (const listener of [...this.closedListeners]) {
      try {
        listener()
      } catch (error) {
        console.error('[desktop] host-closed listener threw:', error)
      }
    }
  }
}
