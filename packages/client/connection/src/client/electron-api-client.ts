/** Electron renderer API carrier: IPC uplink plus one preload subscription per downstream event stream. */

import type { ApiProxy, HostFrame, MuxFrame, RpcRequest, ServerRequest } from './api.ts'
import { AbstractApiClient } from './api.ts'
import { hostFrameSchema, muxFrameSchema } from '@deepseek-ai/dsh-host-apiproxy/api/events.schema'
import { serverRequestSchema } from '@deepseek-ai/dsh-host-apiproxy/api/rpc.schema'
import type {
  DesktopRendererBridge, DesktopStreamName,
} from '@deepseek-ai/dsh-host-apiproxy/api/desktop'

type SocketItem<F> = { kind: 'frame'; envelope: RpcRequest<F> } | { kind: 'end' }
type Parser<F> = { parse(value: unknown): F }

/**
 * Run one fetch-shaped request through the preload bridge: the JSON body is a
 * `ClientRequest` full form, and the response is the gateway's status plus its
 * raw response text, wrapped as a Response so the shared carrier code
 * (unary/respond, generic RPC channels) parses it exactly as it would parse an
 * HTTP response.
 * @param bridge - the preload-exposed desktop bridge face.
 * @param init - fetch init whose string body carries the full form.
 * @returns the wrapped gateway response.
 */
export function electronBridgeFetch(bridge: DesktopRendererBridge, init?: RequestInit): Promise<Response> {
  const bodyText = typeof init?.body === 'string' ? init.body : undefined
  if (bodyText === undefined) {
    return Promise.reject(new Error('electron api client: calls must carry a JSON body'))
  }
  return bridge.api(JSON.parse(bodyText)).then(({ status, body }) =>
    new Response(body, {
      status,
      headers: { 'content-type': 'application/json' },
    }))
}

/**
 * Electron platform subclass: unary/respond travel through the preload bridge
 * (`window.dshDesktop.api`), mux/host subscribe to the bridge's downlink
 * streams. The main process owns the trust fence — only it forwards renderer
 * messages to the host — so this carrier performs no origin checks of its own.
 */
export class ElectronApiClient extends AbstractApiClient {
  /** @param bridge - the preload-exposed desktop bridge face. */
  constructor(private readonly bridge: DesktopRendererBridge) {
    super()
  }

  protected doFetch(_input: URL, init?: RequestInit): Promise<Response> {
    return electronBridgeFetch(this.bridge, init)
  }

  protected override openMux(
    _payload: Parameters<ApiProxy['events']['mux']>[0]['payload'],
    signal: AbortSignal,
    onOpen?: () => void,
  ): AsyncIterable<RpcRequest<MuxFrame>> {
    return this.readIpc('mux', signal, muxFrameSchema, onOpen)
  }

  protected override openHost(
    _payload: Parameters<ApiProxy['events']['host']>[0]['payload'],
    signal: AbortSignal,
    onOpen?: () => void,
  ): AsyncIterable<RpcRequest<HostFrame>> {
    return this.readIpc('host', signal, hostFrameSchema, onOpen)
  }

  private async *readIpc<F extends MuxFrame | HostFrame>(
    stream: DesktopStreamName,
    signal: AbortSignal,
    frameSchema: Parser<F>,
    onOpen?: () => void,
  ): AsyncGenerator<RpcRequest<F>> {
    const inbox: SocketItem<F>[] = []
    let wake: (() => void) | undefined
    let unsubscribe: () => void = () => {}
    const enqueue = (item: SocketItem<F>): void => {
      inbox.push(item)
      wake?.()
      wake = undefined
    }
    const handleFrame = (raw: unknown): void => {
      let full: ServerRequest
      let frame: F
      try {
        full = serverRequestSchema.parse(raw)
        frame = frameSchema.parse(full.payload)
      } catch (error) {
        console.error(`[client-connection] dropping malformed desktop frame on ${stream}:`, error)
        return
      }
      this.onEnvelope(full)
      enqueue({ kind: 'frame', envelope: { rpcId: full.rpcId, payload: frame } })
    }
    const handleClosed = (): void => { enqueue({ kind: 'end' }) }
    const handleAbort = (): void => { unsubscribe(); enqueue({ kind: 'end' }) }
    unsubscribe = this.bridge.subscribe(stream, handleFrame)
    const unregisterClosed = this.bridge.onClosed(handleClosed)
    signal.addEventListener('abort', handleAbort, { once: true })
    if (signal.aborted) handleAbort()
    else onOpen?.()
    try {
      while (true) {
        while (inbox.length > 0) {
          const item = inbox.shift() as SocketItem<F>
          if (item.kind === 'end') return
          yield item.envelope
        }
        await new Promise<void>((resolve) => { wake = resolve })
      }
    } finally {
      signal.removeEventListener('abort', handleAbort)
      unsubscribe()
      unregisterClosed()
    }
  }
}
