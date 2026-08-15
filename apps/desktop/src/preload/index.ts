/**
 * Preload bridge (`window.dshDesktop`): the renderer's only access to the host
 * and the page protocol. Runs sandboxed (CJS), exposes exactly the
 * `DesktopRendererBridge` face, and performs no other work. IPC channel names
 * are a private contract with the main process (`src/main/ipc-gateway.ts`);
 * they are duplicated here because the sandboxed preload cannot import the
 * main-side module that owns them.
 * @module @deepseek-ai/dsh-desktop/preload
 */

import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type {
  DesktopMenuAction, DesktopRendererBridge, DesktopStreamName,
} from '@deepseek-ai/dsh-host-apiproxy/api/desktop'

const IPC_API = 'dsh:api'
const IPC_HOST_CLOSED = 'dsh:host-closed'
const IPC_MENU_ACTION = 'dsh:menu-action'
const IPC_DOWNLINK = (stream: DesktopStreamName): string => `dsh:downlink:${stream}`

const bridge: DesktopRendererBridge = {
  api: body => ipcRenderer.invoke(IPC_API, body) as Promise<{ status: number; body: string }>,
  subscribe: (stream, onFrame) => {
    const channel = IPC_DOWNLINK(stream)
    const listener = (_event: IpcRendererEvent, body: unknown): void => { onFrame(body) }
    ipcRenderer.on(channel, listener)
    return () => { ipcRenderer.removeListener(channel, listener) }
  },
  onClosed: (callback) => {
    const listener = (): void => { callback() }
    ipcRenderer.on(IPC_HOST_CLOSED, listener)
    return () => { ipcRenderer.removeListener(IPC_HOST_CLOSED, listener) }
  },
  onMenuAction: (callback) => {
    const listener = (_event: IpcRendererEvent, action: DesktopMenuAction): void => { callback(action) }
    ipcRenderer.on(IPC_MENU_ACTION, listener)
    return () => { ipcRenderer.removeListener(IPC_MENU_ACTION, listener) }
  },
}

contextBridge.exposeInMainWorld('dshDesktop', bridge)
