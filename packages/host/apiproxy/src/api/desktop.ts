/**
 * Desktop IPC protocol: the JSON channel between the Electron main process and
 * the dsh host process it spawns (`dsh --profile desktop`), carried over
 * `child_process` IPC. This is a private transport channel of the desktop
 * surface — distinct from the four-quadrant client protocol — so it needs no
 * RpcMethodMap row and no zod envelope: the payloads are validated by the
 * existing wire schemas on the consuming side (`clientRequestSchema` in the
 * host bridge, `serverRequestSchema`/frame schemas in the renderer carrier).
 * The full forms travel verbatim (`body: unknown` here) so this module stays
 * dependency-free and browser-safe.
 *
 * Direction discipline: the host mints `api:response`/`boot:response`/
 * `bundle:response` ids only as echoes of main's `api`/`boot`/`bundle`
 * requests (the ids are opaque correlation tokens, never business ids).
 * @module @deepseek-ai/dsh-host-apiproxy/api/desktop
 */

/** The two server→client logical streams, named like the client protocol paths. */
export type DesktopStreamName = 'mux' | 'host'

/**
 * The host-side face desktop-native providers use: run one native action in
 * the Electron main process. Provided as `ctx.desktopBridge` by the desktop
 * transport (a consumer-side service, not a capability seam — the action
 * vocabulary is the {@link DesktopRequestMethod} closed union).
 */
export interface DesktopBridgeRequests {
  /**
   * Ask the Electron main process for one native action.
   * @param method - the closed action vocabulary row.
   * @param payload - the action's input (a directory for pickDirectory, a ref
   * and value for the keychain rows).
   * @returns the action's value (chosen path, stored/retrieved secret).
   * @throws on a native failure or when the host is down.
   */
  request(method: DesktopRequestMethod, payload: unknown): Promise<unknown>
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Host-initiated native actions served by the Electron main process. */
    desktopBridge: DesktopBridgeRequests
  }
}

/**
 * The renderer-facing preload bridge (`window.dshDesktop`), implemented by the
 * desktop shell's preload script. The renderer's `ElectronApiClient` consumes
 * exactly this face; nothing else in the page may touch the IPC channel.
 */
export interface DesktopRendererBridge {
  /**
   * Run one client→server full form through the host gateway.
   * @param body - the raw `ClientRequest` full form.
   * @returns the gateway's status and raw response text (envelope, receipt, or failure).
   */
  api(body: unknown): Promise<{ status: number; body: string }>
  /**
   * Subscribe to one downlink stream.
   * @param stream - the logical stream name.
   * @param onFrame - receives each server→client full form (`ServerRequest`).
   * @returns the unsubscribe function.
   */
  subscribe(stream: DesktopStreamName, onFrame: (body: unknown) => void): () => void
  /**
   * Register a host-channel-closed notification (the host process exited or was
   * restarted; the renderer should reconnect).
   * @param callback - fired at most once per channel loss.
   * @returns the unsubscribe function.
   */
  onClosed(callback: () => void): () => void
  /**
   * Register a native menu/tray/deep-link action notification.
   * @param callback - receives the structured action and its payload.
   * @returns the unsubscribe function.
   */
  onMenuAction(callback: (action: DesktopMenuAction) => void): () => void
}

/**
 * One renderer-facing native action (application menu, tray, or deep link),
 * structured so a payload rides with its kind. `activate-session` is 1-based
 * (Cmd/Ctrl+1..9); `open-session` targets one listed session id;
 * `deep-link-open` carries the parsed `dsh://open` target.
 */
export type DesktopMenuAction =
  | { readonly kind: 'new-session' }
  | { readonly kind: 'command-palette' }
  | { readonly kind: 'open-workspace' }
  | { readonly kind: 'permission-preset' }
  | { readonly kind: 'activate-session'; readonly index: number }
  | { readonly kind: 'open-session'; readonly sessionId: string }
  | { readonly kind: 'deep-link-open'; readonly workspace?: string; readonly session?: string }

/** Host → main: readiness and pushed/pulled payloads. */
export type DesktopHostMessage =
  | { type: 'ready' }
  | {
    /** One server→client full form (`ServerRequest`) on a subscribed stream. */
    type: 'frame'
    stream: DesktopStreamName
    body: unknown
  }
  | {
    /**
     * Host-initiated desktop request: a host-side provider (directory picker,
     * keychain) asks the Electron main process for a native action only it can
     * perform (dialog, safeStorage). The response is a `desktop:response`
     * message carrying the same id.
     */
    type: 'desktop:request'
    id: string
    method: DesktopRequestMethod
    payload: unknown
  }
  | {
    /**
     * Echo of a main `api` request: the gateway's status plus its raw response
     * text. The body is passed through unparsed — `callUnary` parses a
     * `ServerResponse` envelope and `respond` parses a receipt, exactly as on
     * the HTTP path, and a non-2xx status surfaces as a transport failure.
     */
    type: 'api:response'
    id: string
    status: number
    body: string
  }
  | {
    /** Echo of a main `boot` request: the composed `__DSH_BOOT__` graph. */
    type: 'boot:response'
    body: unknown
  }
  | {
    /**
     * Echo of a main `bundle` request: the client-bundle (or `.map`) source
     * as base64, or `null` for an unknown id / unreadable bundle.
     */
    type: 'bundle:response'
    id: string
    map: boolean
    body: string | null
  }
  | {
    /** An inbound request failed before a typed response existed (validation, missing service). */
    type: 'error'
    id: string
    message: string
  }

/** Main → host: requests and stream subscriptions. */
export type DesktopMainMessage =
  | {
    /** One client→server full form (`ClientRequest`) to run through the api gateway. */
    type: 'api'
    id: string
    body: unknown
  }
  | {
    /** Open (or re-open) one downlink stream; frames flow as `frame` messages. */
    type: 'subscribe'
    stream: DesktopStreamName
  }
  | {
    /** Close one downlink stream previously opened with `subscribe`. */
    type: 'unsubscribe'
    stream: DesktopStreamName
  }
  | {
    /** Fetch the composed boot graph for `window.__DSH_BOOT__` injection. */
    type: 'boot'
  }
  | {
    /** Fetch one client-bundle (or its source map) as base64 text. */
    type: 'bundle'
    id: string
    map?: boolean
  }
  | {
    /** Echo of a host `desktop:request`: the native action's outcome. */
    type: 'desktop:response'
    id: string
    ok: boolean
    /** The action's value on success (a chosen path, a stored secret, ...). */
    value?: unknown
    /** Human-readable failure on error. */
    error?: string
  }

/**
 * The host-initiated native actions the Electron main process performs. Each
 * method is a closed vocabulary row; add a method here and a matching handler
 * in the desktop shell's host-process actions.
 */
export type DesktopRequestMethod = 'pickDirectory' | 'keychain:get' | 'keychain:set' | 'keychain:delete'
