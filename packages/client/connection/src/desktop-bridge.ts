/**
 * Desktop transport (host side): carries the four-quadrant protocol between the
 * Electron renderer and this host process over `child_process` IPC, with no
 * HTTP server and no listening port. The Electron main process owns the
 * channel — it forwards unary/respond requests as `api` messages, relays
 * `frame` messages to the renderer's `ElectronApiClient`, and pulls the boot
 * graph and client bundles for the renderer's custom protocol. The message
 * vocabulary is `DesktopMainMessage`/`DesktopHostMessage`
 * (`@deepseek-ai/dsh-host-apiproxy/api/desktop`); payloads are validated by
 * the existing wire schemas on the consuming side, so this bridge never
 * re-validates what the gateway or the carrier already parsed.
 *
 * Trust model: this transport replaces the browser-trust fence, it does not
 * weaken it. The channel exists only between the trusted main process and this
 * host (child_process IPC is process-scoped, not reachable from any page), and
 * the main process itself verifies the sender window before forwarding a
 * message. No anonymous caller exists here, so the privileged-method gate the
 * HTTP carrier applies to LAN clients needs no mirror.
 * @module @deepseek-ai/dsh-client-connection/desktop
 */

import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import type { Context } from '@deepseek-ai/cordis'
import type {
  ApiProxy, RpcError, ServerResponse,
} from '@deepseek-ai/dsh-host-apiproxy/api'
import {
  clientRequestSchema, RpcId,
} from '@deepseek-ai/dsh-host-apiproxy/api'
import { toFetchHandler } from '@deepseek-ai/dsh-host-apiproxy'
import type {
  DesktopBridgeRequests, DesktopHostMessage, DesktopMainMessage, DesktopRequestMethod, DesktopStreamName,
} from '@deepseek-ai/dsh-host-apiproxy/api/desktop'
import type { ClientModuleRegistry } from '@deepseek-ai/dsh-client-modules'
import { failureFrame, serverRequest } from './websocket-downlink.ts'

/** Fake authority for the synthetic gateway request (mirrors the HTTP bridge). */
const INTERNAL_BASE = 'http://dsh.internal'

/** The web carrier's fallback id for an unparseable envelope. */
const INVALID_REQUEST_RPC_ID = RpcId('invalid-request')

function errorResponse(rpcId: ServerResponse['rpcId'], error: RpcError): ServerResponse {
  return { type: 'server-response', rpcId, result: { ok: false, error } }
}

/**
 * The IPC face the bridge talks to: a bidirectional message channel. The real
 * implementation rides `child_process` IPC; tests inject an in-memory fake so
 * the bridge never touches the process channel it is tested under.
 */
export interface DesktopChannel {
  /** Whether the channel can carry messages right now (the real one needs an IPC parent). */
  readonly available: boolean
  /** Send one host→main message. */
  send(message: DesktopHostMessage): void
  /**
   * Subscribe to main→host messages.
   * @param listener - receives each message.
   * @returns the unsubscribe function.
   */
  onMessage(listener: (message: DesktopMainMessage) => void): () => void
}

/** The child_process IPC channel: parent sends via `process.send`, listens on `message`. */
export const processDesktopChannel: DesktopChannel = {
  get available(): boolean {
    return process.send !== undefined
  },
  send(message: DesktopHostMessage): void {
    // process.send returns false when the parent is gone; nothing left to say.
    process.send?.(message)
  },
  onMessage(listener: (message: DesktopMainMessage) => void): () => void {
    const wrapped = listener as unknown as (message: unknown, sendHandle: unknown) => void
    process.on('message', wrapped)
    return () => { process.off('message', wrapped) }
  },
}

/**
 * The desktop transport bridge: one instance owns the IPC channel, the api
 * gateway relay, the two downlink pumps, the boot/bundle pull surface, and
 * host-initiated desktop requests. Created by the connection plugin when
 * `transport: desktop`; throws when the channel has no parent, so a
 * misconfiguration fails loud at load.
 */
export class DesktopBridge implements DesktopBridgeRequests {
  /** In-flight downlink pumps, keyed by stream, for teardown. */
  private readonly signals = new Map<DesktopStreamName, AbortController>()
  private readonly pumps = new Set<Promise<void>>()
  private readonly offMessage: () => void
  /** In-flight host→main native requests, keyed by correlation id. */
  private readonly desktopPending = new Map<string, {
    resolve(value: unknown): void
    reject(error: Error): void
  }>()

  /**
   * Open the channel and mount the message handler.
   * @param ctx - connection plugin context (apiProxy/clientModules arrive by injection).
   * @param channel - the IPC face; defaults to the child_process channel.
   */
  constructor(
    private readonly ctx: Context,
    private readonly channel: DesktopChannel = processDesktopChannel,
  ) {
    if (!channel.available) {
      throw new Error('client-connection: desktop transport requires an IPC parent process (spawn the host with stdio: ipc)')
    }
    this.offMessage = channel.onMessage((message) => { this.dispatch(message) })
    this.announceReady()
  }

  /** Dispose the bridge: stop pumps and detach the channel listener. */
  dispose(): void {
    this.offMessage()
    for (const controller of this.signals.values()) controller.abort()
    this.signals.clear()
    for (const pending of this.desktopPending.values()) pending.reject(new Error('desktop bridge disposed'))
    this.desktopPending.clear()
    void Promise.allSettled(this.pumps).then(() => { this.pumps.clear() })
  }

  /**
   * Run one native action in the Electron main process.
   * @param method - the closed action vocabulary row.
   * @param payload - the action's input.
   * @returns the action's value, or undefined when the host is gone.
   * @throws on a native failure reported by the main process.
   */
  request(method: DesktopRequestMethod, payload: unknown): Promise<unknown> {
    const id = randomUUID()
    return new Promise<unknown>((resolve, reject) => {
      this.desktopPending.set(id, { resolve, reject })
      this.send({ type: 'desktop:request', id, method, payload })
    })
  }

  private send(message: DesktopHostMessage): void {
    this.channel.send(message)
  }

  /** Signal readiness only after the Loader tree settles (a sibling failure must not announce a live app). */
  private announceReady(): void {
    const settled = this.ctx.get('loader')?.await()
    if (settled === undefined) {
      this.send({ type: 'ready' })
      return
    }
    void settled.then(() => {
      // The tree can be disposed mid-boot; a ready line for a dead host only misleads.
      if (this.ctx.get('loader') !== undefined) this.send({ type: 'ready' })
    }, () => {})
  }

  private dispatch(message: DesktopMainMessage): void {
    switch (message.type) {
      case 'api':
        void this.handleApi(message.id, message.body)
        break
      case 'subscribe':
        this.startPump(message.stream)
        break
      case 'unsubscribe':
        this.stopPump(message.stream)
        break
      case 'boot':
        this.handleBoot()
        break
      case 'bundle':
        void this.handleBundle(message.id, message.map === true)
        break
      case 'desktop:response': {
        const pending = this.desktopPending.get(message.id)
        if (pending === undefined) return
        this.desktopPending.delete(message.id)
        if (message.ok) pending.resolve(message.value)
        else pending.reject(new Error(`desktop request failed: ${message.error ?? 'unknown error'}`))
        break
      }
      default:
        this.send({ type: 'error', id: 'protocol', message: `unknown desktop message type ${JSON.stringify((message as { type?: unknown }).type)}` })
    }
  }

  /**
   * Run one client→server full form through the same gateway the HTTP carrier
   * uses, and echo the gateway's response verbatim (envelope, receipt, or
   * failure). The response body passes through unparsed: `callUnary` parses a
   * `ServerResponse` and `respond` parses a receipt, exactly as on the web
   * path.
   * @param id - main's correlation token.
   * @param body - the raw `ClientRequest` full form.
   */
  private async handleApi(id: string, body: unknown): Promise<void> {
    try {
      const parsed = clientRequestSchema.safeParse(body)
      let rpcId: ServerResponse['rpcId']
      if (!parsed.success) {
        const rawId = (body as { rpcId?: unknown } | null)?.rpcId
        rpcId = typeof rawId === 'string' ? RpcId(rawId) : INVALID_REQUEST_RPC_ID
        this.send({ type: 'api:response', id, status: 200, body: JSON.stringify(errorResponse(rpcId, {
          code: 'bad-request',
          message: 'invalid client-request message',
          details: { issues: parsed.error.issues },
        })) })
        return
      }
      const envelope = parsed.data
      const api = this.ctx.get('apiProxy')
      if (api === undefined) {
        this.send({ type: 'api:response', id, status: 200, body: JSON.stringify(errorResponse(envelope.rpcId, {
          code: 'internal',
          message: 'api gateway unavailable',
          details: {},
        })) })
        return
      }
      const response = await toFetchHandler(api).fetch(new Request(
        new URL(`/api/${envelope.method}`, INTERNAL_BASE),
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        },
      ))
      const text = await response.text()
      this.send({ type: 'api:response', id, status: response.status, body: text })
    } catch (error) {
      // A gateway throw is a host failure, not a business result: surface it
      // as a transport-level error so the carrier can fail the request.
      this.send({ type: 'error', id, message: `api gateway failure: ${String(error)}` })
    }
  }

  /** Open one downlink stream (idempotent per stream). */
  private startPump(stream: DesktopStreamName): void {
    if (this.signals.has(stream)) return
    const controller = new AbortController()
    this.signals.set(stream, controller)
    // ctx.inject settles into a Fiber; normalize to a real promise so the
    // teardown set can await it.
    const pump = Promise.resolve(
      this.ctx.inject(['apiProxy'], apiCtx => this.pump(apiCtx.apiProxy, stream, controller.signal)),
    ).then(() => {})
    this.pumps.add(pump)
    void pump.finally(() => { this.pumps.delete(pump) })
  }

  /** Close one downlink stream; its pump ends and later frames stop flowing. */
  private stopPump(stream: DesktopStreamName): void {
    const controller = this.signals.get(stream)
    if (controller === undefined) return
    controller.abort()
    this.signals.delete(stream)
  }

  /** Pump one server→client stream into `frame` messages, mirroring the WebSocket pump's failure semantics. */
  private async pump(api: ApiProxy, stream: DesktopStreamName, signal: AbortSignal): Promise<void> {
    const source = stream === 'mux'
      ? api.events.mux({ rpcId: RpcId(randomUUID()), payload: {} }, signal)
      : api.events.host({ rpcId: RpcId(randomUUID()), payload: {} }, signal)
    try {
      for await (const frame of source) {
        this.send({ type: 'frame', stream, body: serverRequest(frame) })
      }
    } catch (error) {
      if (!signal.aborted) this.send({ type: 'frame', stream, body: failureFrame(error) })
    }
  }

  /** Answer a boot-graph pull with the composed `__DSH_BOOT__` graph. */
  private handleBoot(): void {
    const modules = this.clientModules()
    if (modules === undefined) return
    this.send({ type: 'boot:response', body: modules.graph() })
  }

  /**
   * Answer a bundle pull with the bundle (or `.map`) source as base64.
   * @param id - the client entry id (package name).
   * @param map - whether the source map is wanted.
   */
  private async handleBundle(id: string, map: boolean): Promise<void> {
    const modules = this.clientModules()
    if (modules === undefined) return
    const base = modules.clientPath(id)
    if (base === undefined) {
      this.send({ type: 'bundle:response', id, map, body: null })
      return
    }
    try {
      const buffer = await readFile(map ? `${base}.map` : base)
      this.send({ type: 'bundle:response', id, map, body: buffer.toString('base64') })
    } catch {
      // Registered but unreadable (bundle not built yet): a loud null beats a hang.
      this.send({ type: 'bundle:response', id, map, body: null })
    }
  }

  private clientModules(): ClientModuleRegistry | undefined {
    const modules = this.ctx.get('clientModules')
    if (modules === undefined) {
      this.send({ type: 'error', id: 'service', message: 'client-modules unavailable' })
    }
    return modules
  }
}
