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

/** The DeepSeek whale mark on the brand tile, sized for the tray (32px reads crisply on hi-DPI). */
const TRAY_ICON_DATA_URL = [
  'data:image/svg+xml;base64,',
  Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">'
    + '<rect width="32" height="32" rx="7" fill="#4d6bfe"/>'
    + '<g fill="#ffffff">'
    + '<circle cx="8.4" cy="16.8" r="4.4"/>'
    + '<ellipse cx="17" cy="16.8" rx="6.8" ry="3.6"/>'
    + '<path d="M 22 13.2 L 28.8 16.8 L 22 20.4 L 24.4 16.8 Z"/>'
    + '</g>'
    + '<circle cx="7.2" cy="15.8" r="1.1" fill="#4d6bfe"/>'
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
