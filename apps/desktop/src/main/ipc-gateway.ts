/**
 * IPC gateway for the desktop shell: the renderer's only reach into the host.
 * Every channel verifies the sender — only the app window's main frame may
 * invoke the bridge — and the host process is itself the only peer of the
 * child IPC channel, so no anonymous caller exists anywhere in the path.
 * @module @deepseek-ai/dsh-desktop/ipc-gateway
 */

import { ipcMain, type BrowserWindow, type WebContents } from 'electron'
import type { HostProcess } from './host-process.ts'

/**
 * Channel names shared with the preload bridge (window.dshDesktop). The
 * sandboxed preload cannot import this main-side module, so it duplicates the
 * literals; keep both sides in sync when changing a name.
 */
const IPC_API = 'dsh:api'
const IPC_DOWNLINK = (stream: 'mux' | 'host'): string => `dsh:downlink:${stream}`
const IPC_HOST_CLOSED = 'dsh:host-closed'

/**
 * The gateway's downlink broadcast: forward one host frame to the window.
 * @param window - the target window.
 * @param stream - the logical stream ('mux' or 'host').
 * @param body - the server→client full form.
 */
export function sendDownlink(window: BrowserWindow, stream: 'mux' | 'host', body: unknown): void {
  if (window.isDestroyed()) return
  window.webContents.send(IPC_DOWNLINK(stream), body)
}

/**
 * Broadcast host-channel loss so the renderer's carriers end their streams and
 * the connection loop reconnects.
 * @param window - the target window.
 */
export function sendHostClosed(window: BrowserWindow): void {
  if (window.isDestroyed()) return
  window.webContents.send(IPC_HOST_CLOSED)
}

/** The app window loads only dsh-app://app/...; anything else is not our page. */
function isTrustedSender(sender: WebContents): boolean {
  if (sender.isDestroyed()) return false
  return sender.mainFrame.url.startsWith('dsh-app://app/')
}

/**
 * Wire the ipcMain handlers against a host process.
 * @param host - the desktop-profile host.
 * @param windowOf - resolve the WebContents' owning window (undefined for foreign senders).
 */
export function wireIpc(host: HostProcess, windowOf: (sender: WebContents) => BrowserWindow | undefined): void {
  ipcMain.handle(IPC_API, async (event, body: unknown) => {
    const sender = event.sender
    if (windowOf(sender) === undefined || !isTrustedSender(sender)) {
      throw new Error('desktop: untrusted ipc sender')
    }
    return host.apiRequest(body)
  })
}
