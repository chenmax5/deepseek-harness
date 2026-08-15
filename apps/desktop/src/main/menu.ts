/**
 * Application menu for the desktop shell. Actions that need the renderer
 * (new session, command palette, open workspace, permission preset) broadcast
 * a `dsh:menu-action` message; the renderer's `ui-desktop` plugin reacts.
 * Main-side actions (new window, restart host, quit) are wired directly.
 * @module @deepseek-ai/dsh-desktop/menu
 */

import { app, BrowserWindow, Menu, type MenuItemConstructorOptions } from 'electron'
import type { DesktopMenuAction } from '@deepseek-ai/dsh-host-apiproxy/api/desktop'

/** Renderer-facing menu/tray/deep-link actions the ui-desktop client plugin handles. */
export type MenuAction = DesktopMenuAction

/** The channel the shell broadcasts menu actions on. */
const MENU_ACTION_CHANNEL = 'dsh:menu-action'

/** Main-side actions wired by the shell. */
export interface MenuActions {
  newWindow(): void
  restartHost(): void
  exportDiagnostics(): void
  checkForUpdates(): void
  quit(): void
}

/**
 * Broadcast one renderer-facing menu action to every window.
 * @param windows - the live windows.
 * @param action - the action name.
 */
export function broadcastMenuAction(windows: readonly BrowserWindow[], action: MenuAction): void {
  for (const win of windows) {
    if (!win.isDestroyed()) win.webContents.send(MENU_ACTION_CHANNEL, action)
  }
}

/**
 * Build and install the application menu.
 * @param windows - supplier of the current live windows (menu items read it
 * at click time).
 * @param actions - the main-side action handlers.
 */
export function installAppMenu(
  windows: () => readonly BrowserWindow[],
  actions: MenuActions,
): void {
  const send = (action: MenuAction): void => { broadcastMenuAction(windows(), action) }
  // Cmd/Ctrl+1..9 switch among the recent sessions; the renderer derives the
  // order (host list order, blank New-Session rows excluded) and opens the
  // nth. Labels stay generic because the main process does not know titles.
  const sessionSwitches: MenuItemConstructorOptions[] = Array.from({ length: 9 }, (_, offset) => ({
    label: `切换到会话 ${offset + 1}`,
    accelerator: `CmdOrCtrl+${offset + 1}`,
    click: () => { send({ kind: 'activate-session', index: offset + 1 }) },
  }))
  const template: MenuItemConstructorOptions[] = [
    {
      label: '文件',
      submenu: [
        { label: '新建会话', accelerator: 'CmdOrCtrl+N', click: () => { send({ kind: 'new-session' }) } },
        { label: '打开工作区…', accelerator: 'CmdOrCtrl+O', click: () => { send({ kind: 'open-workspace' }) } },
        { label: '新建窗口', accelerator: 'CmdOrCtrl+Shift+N', click: () => { actions.newWindow() } },
        { type: 'separator' },
        { label: '重启后端', click: () => { actions.restartHost() } },
        { label: '导出诊断包…', click: () => { actions.exportDiagnostics() } },
        { type: 'separator' },
        { label: '退出', accelerator: 'CmdOrCtrl+Q', click: () => { actions.quit() } },
      ],
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '会话',
      submenu: [
        { label: '命令面板', accelerator: 'CmdOrCtrl+K', click: () => { send({ kind: 'command-palette' }) } },
        { label: '切换权限预设', accelerator: 'CmdOrCtrl+Shift+P', click: () => { send({ kind: 'permission-preset' }) } },
        { type: 'separator' },
        ...sessionSwitches,
      ],
    },
    {
      label: '视图',
      submenu: [
        { role: 'reload', label: '重新加载' },
        { role: 'toggleDevTools', label: '开发者工具' },
        { type: 'separator' },
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
      ],
    },
    {
      label: '窗口',
      submenu: [
        { role: 'minimize', label: '最小化' },
        { role: 'close', label: '关闭' },
      ],
    },
    {
      label: '帮助',
      role: 'help',
      submenu: [
        {
          label: '检查更新…',
          click: () => { actions.checkForUpdates() },
        },
        { type: 'separator' },
        {
          label: '关于 DeepSeek Harness',
          click: () => { app.showAboutPanel() },
        },
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
