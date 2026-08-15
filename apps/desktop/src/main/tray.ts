/**
 * System tray for the desktop shell: icon, status tooltip, and the actions
 * (new session, open workspace, restart host, quit). The tray is the app's
 * "still alive" surface — the window hides to it instead of quitting.
 * @module @deepseek-ai/dsh-desktop/tray
 */

import { Menu, Tray, nativeImage } from 'electron'

/** Tray actions; the shell wires them to window/host/app behavior. */
export interface TrayActions {
  newSession(): void
  openWorkspace(): void
  restartHost(): void
  quit(): void
}

/** A small square mark: a deep-blue rounded tile with a white diamond. */
const TRAY_ICON_DATA_URL = [
  'data:image/svg+xml;base64,',
  Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16">'
    + '<rect width="16" height="16" rx="3" fill="#4d6bfe"/>'
    + '<path d="M8 3 L12 8 L8 13 L4 8 Z" fill="#ffffff"/>'
    + '</svg>',
  ).toString('base64'),
].join('')

/**
 * Create and install the tray.
 * @param actions - the shell-provided action handlers.
 * @returns the tray (kept alive by Electron while referenced).
 */
export function createTray(actions: TrayActions): Tray {
  const tray = new Tray(nativeImage.createFromDataURL(TRAY_ICON_DATA_URL))
  tray.setToolTip('DeepSeek Harness')
  const menu = Menu.buildFromTemplate([
    { label: '新建会话', click: () => { actions.newSession() } },
    { label: '打开工作区…', click: () => { actions.openWorkspace() } },
    { type: 'separator' },
    { label: '重启后端', click: () => { actions.restartHost() } },
    { type: 'separator' },
    { label: '退出', click: () => { actions.quit() } },
  ])
  tray.setContextMenu(menu)
  tray.on('click', () => { actions.newSession() })
  return tray
}
