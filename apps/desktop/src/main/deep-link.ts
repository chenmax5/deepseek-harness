/**
 * `dsh://` deep links for the desktop shell: register the app as the handler
 * and parse incoming URLs (`dsh://open?workspace=...&session=...`). The
 * single-instance app receives the URL on the second instance's argv
 * (Windows/Linux) or the `open-url` event (macOS).
 * @module @deepseek-ai/dsh-desktop/deep-link
 */

import { app } from 'electron'

/** The protocol scheme the shell registers. */
const DEEP_LINK_SCHEME = 'dsh'

/** One parsed deep link; v1 supports `open` with optional workspace/session. */
export interface DeepLink {
  workspace?: string
  session?: string
}

/**
 * Parse a `dsh://` URL into its target.
 * @param raw - the incoming URL.
 * @returns the parsed target, or null when the URL is not a recognized action.
 */
export function parseDeepLink(raw: string): DeepLink | null {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== `${DEEP_LINK_SCHEME}:`) return null
  if (url.hostname !== 'open') return null
  const workspace = url.searchParams.get('workspace') ?? undefined
  const session = url.searchParams.get('session') ?? undefined
  return {
    ...workspace !== undefined ? { workspace } : {},
    ...session !== undefined ? { session } : {},
  }
}

/**
 * Register the app as the `dsh://` handler. In development the executable
 * path plus the app directory must be registered explicitly; packaged builds
 * register via the installer (Phase 3).
 */
export function registerDeepLinkHandler(): void {
  if (process.defaultApp) {
    // Dev: electron.exe <app-dir>; setAsDefaultProtocolClient needs both.
    app.setAsDefaultProtocolClient(DEEP_LINK_SCHEME, process.execPath, [app.getAppPath()])
  } else {
    app.setAsDefaultProtocolClient(DEEP_LINK_SCHEME)
  }
}

/**
 * Extract a deep-link URL from a second-instance argv (Windows/Linux pass the
 * URL as an argument to the first instance).
 * @param argv - the second instance's full argv.
 * @returns the URL, or undefined when absent.
 */
export function deepLinkFromArgv(argv: readonly string[]): string | undefined {
  return argv.find(argument => argument.startsWith(`${DEEP_LINK_SCHEME}://`))
}
