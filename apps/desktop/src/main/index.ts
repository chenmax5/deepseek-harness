/**
 * DeepSeek Harness desktop application entry (Electron main process).
 *
 * Responsibilities stay system-side: window lifecycle (multi-window),
 * single instance, window-state persistence, exit-to-tray, the `dsh-app://`
 * protocol, the IPC gateway to the desktop-profile host, the system tray,
 * the application menu, system notifications, and `dsh://` deep links.
 * Everything harness-shaped — sessions, agents, tools, approvals — lives in
 * the host process (`dsh --profile desktop`), which this app spawns,
 * restarts, and forwards to.
 * @module @deepseek-ai/dsh-desktop
 */

import { app, BrowserWindow, dialog, protocol } from 'electron'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { RpcId } from '@deepseek-ai/dsh-host-apiproxy'
import type { SessionSummary } from '@deepseek-ai/dsh-host-apiproxy/api'
import { HostProcess } from './host-process.ts'
import { electronDesktopActions } from './desktop-actions.ts'
import { DESKTOP_SCHEME, registerDesktopProtocol } from './protocol.ts'
import { sendDownlink, sendHostClosed, wireIpc } from './ipc-gateway.ts'
import { createTray, type TrayActions } from './tray.ts'
import { broadcastMenuAction, installAppMenu } from './menu.ts'
import { watchNotifications } from './notifications.ts'
import { installCrashHandlers } from './crash-handler.ts'
import { collectDiagnosticBundle } from './diagnostics.ts'
import { appendLog } from './logs.ts'
import { installUpdater } from './updater.ts'
import {
  deepLinkFromArgv, parseDeepLink, registerDeepLinkHandler,
  type DeepLink,
} from './deep-link.ts'

// The scheme must be registered privileged before app ready so `dsh-app://`
// parses as a standard secure origin (fetch, CORS, localStorage, script tags).
protocol.registerSchemesAsPrivileged([{
  scheme: DESKTOP_SCHEME,
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
}])

/** Preload path relative to this entry (lib/main → lib/preload). */
const PRELOAD_PATH = fileURLToPath(new URL('../preload/index.cjs', import.meta.url))
/** Window-state persistence file under the app userData dir. */
const WINDOW_STATE_FILE = 'window-state.json'
/** Encrypted keychain file under the app userData dir. */
const KEYCHAIN_FILE = 'keychain.json'

interface WindowState {
  width: number
  height: number
  x?: number
  y?: number
  maximized?: boolean
}

const windows = new Set<BrowserWindow>()
let quitting = false

/** The harness home: `DSH_HOME` when set, else `~/.dsh` (matches the host). */
function harnessHome(): string {
  return process.env.DSH_HOME ?? join(app.getPath('home'), '.dsh')
}

/** The shell log directory under the harness home. */
function shellLogDir(): string {
  return join(harnessHome(), 'logs')
}

const host = new HostProcess(electronDesktopActions(join(app.getPath('userData'), KEYCHAIN_FILE)), shellLogDir())

function windowStatePath(): string {
  return join(app.getPath('userData'), WINDOW_STATE_FILE)
}

/** Load the persisted window state; malformed or absent state falls back to defaults. */
function loadWindowState(): WindowState {
  try {
    const parsed = JSON.parse(readFileSync(windowStatePath(), 'utf8')) as Partial<WindowState>
    return {
      width: typeof parsed.width === 'number' ? parsed.width : 1280,
      height: typeof parsed.height === 'number' ? parsed.height : 800,
      ...typeof parsed.x === 'number' ? { x: parsed.x } : {},
      ...typeof parsed.y === 'number' ? { y: parsed.y } : {},
      ...parsed.maximized === true ? { maximized: true } : {},
    }
  } catch {
    return { width: 1280, height: 800 }
  }
}

/** Persist the current window bounds (best-effort; a write failure is not fatal). */
function saveWindowState(win: BrowserWindow): void {
  if (win.isDestroyed() || win.isMinimized()) return
  const bounds = win.getNormalBounds()
  const state: WindowState = {
    width: bounds.width,
    height: bounds.height,
    x: bounds.x,
    y: bounds.y,
    ...win.isMaximized() ? { maximized: true } : {},
  }
  try {
    writeFileSync(windowStatePath(), JSON.stringify(state))
  } catch (error) {
    console.error('[desktop] failed to persist window state:', error)
  }
}

/** Run one unary client method against the host (main-side helper, e.g. the quit check). */
async function unary(method: string, payload: object): Promise<unknown> {
  const { status, body } = await host.apiRequest({
    type: 'client-request',
    rpcId: RpcId(randomUUID()),
    method,
    payload,
  })
  if (status !== 200) throw new Error(`dsh host: ${method} returned ${status}`)
  return JSON.parse(body)
}

/** Whether any session is running; drives the quit confirmation. */
async function hasRunningSessions(): Promise<boolean> {
  try {
    const full = await unary('session.list', {}) as { result: { ok: boolean; value?: { items: SessionSummary[] } } }
    if (!full.result.ok) return false
    return full.result.value?.items.some(item => item.running) ?? false
  } catch {
    // Host down or mid-restart: do not block quitting on a dead host.
    return false
  }
}

/** Ask the operator whether to quit while sessions are running; false keeps the app alive. */
async function confirmQuitWhileRunning(win: BrowserWindow | undefined): Promise<boolean> {
  if (!await hasRunningSessions()) return true
  const options = {
    type: 'warning' as const,
    buttons: ['Quit anyway', 'Cancel'],
    defaultId: 1,
    cancelId: 1,
    message: 'Sessions are still running',
    detail: 'Quitting now interrupts running agent work. Quit anyway?',
  }
  const choice = win === undefined
    ? dialog.showMessageBoxSync(options)
    : dialog.showMessageBoxSync(win, options)
  return choice === 0
}

/** Ask the operator where to write the diagnostic bundle, then collect it. */
async function exportDiagnostics(): Promise<void> {
  const home = harnessHome()
  const win = firstWindow()
  const defaultName = `dsh-diagnostics-${new Date().toISOString().replace(/[:.]/g, '-')}.zip`
  const options = {
    title: '导出诊断包',
    defaultPath: join(app.getPath('downloads'), defaultName),
    filters: [{ name: 'Diagnostic bundle', extensions: ['zip'] }],
  }
  const chosen = win === undefined
    ? await dialog.showSaveDialog(options)
    : await dialog.showSaveDialog(win, options)
  if (chosen.canceled) return
  try {
    const entries = await collectDiagnosticBundle(home, chosen.filePath)
    appendLog(shellLogDir(), 'desktop.log', `[diagnostics] exported ${entries.length} entries to ${chosen.filePath}`)
  } catch (error) {
    appendLog(shellLogDir(), 'desktop.log', `[diagnostics] export failed: ${error instanceof Error ? error.message : String(error)}`)
    void dialog.showMessageBox({ type: 'error', message: '导出诊断包失败', detail: error instanceof Error ? error.message : String(error) })
  }
}

/** The real quit path: confirm, then stop the host and exit. */
async function quit(): Promise<void> {
  if (quitting) return
  if (!await confirmQuitWhileRunning([...windows][0])) return
  quitting = true
  host.stop()
  app.quit()
}

function createWindow(): BrowserWindow {
  const state = loadWindowState()
  const win = new BrowserWindow({
    width: state.width,
    height: state.height,
    ...state.x !== undefined ? { x: state.x } : {},
    ...state.y !== undefined ? { y: state.y } : {},
    show: false,
    title: 'DeepSeek Harness',
    webPreferences: {
      preload: PRELOAD_PATH,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  windows.add(win)
  win.once('ready-to-show', () => {
    if (state.maximized === true) win.maximize()
    win.show()
  })
  win.on('resize', () => { saveWindowState(win) })
  win.on('move', () => { saveWindowState(win) })
  win.on('maximize', () => { saveWindowState(win) })
  win.on('unmaximize', () => { saveWindowState(win) })
  // Close hides to the tray instead of quitting; only the explicit quit path
  // (tray Exit / Cmd+Q / app quit) destroys windows.
  win.on('close', (event) => {
    if (quitting) return
    event.preventDefault()
    win.hide()
  })
  win.on('closed', () => {
    windows.delete(win)
  })
  // Cold-start deep-link flush: an action parked while this window was
  // loading arrives the moment the page can mount its listener.
  win.webContents.on('did-finish-load', () => {
    if (pendingDeepLink !== null) {
      const target = pendingDeepLink
      pendingDeepLink = null
      broadcastMenuAction([win], { kind: 'deep-link-open', ...target })
    }
  })
  // Keyless fixture mode for development and the e2e lane: the page URL gains
  // the same ?fixture marker the browser lane uses, so the shell boots the
  // fixture carrier instead of the desktop IPC transport.
  const fixtureQuery = process.env.DSH_DESKTOP_FIXTURE === '1' ? '?fixture=1' : ''
  void win.loadURL(`${DESKTOP_SCHEME}://app/index.html${fixtureQuery}`)
  return win
}

/** The live windows, as a snapshot array. */
function liveWindows(): BrowserWindow[] {
  return [...windows].filter(win => !win.isDestroyed())
}

/** The first live window (or none). */
function firstWindow(): BrowserWindow | undefined {
  return liveWindows()[0]
}

/** Focus one window (restore when minimized). */
function focusWindow(win: BrowserWindow): void {
  if (win.isMinimized()) win.restore()
  win.focus()
}

// A deep link that arrives before any window finished loading is parked here
// and flushed to the first window that finishes (cold-start: the renderer's
// menu-action listener is not mounted until the page boots).
let pendingDeepLink: DeepLink | null = null

/**
 * Apply one parsed deep link: focus a window and forward the target to the
 * renderer as a `deep-link-open` menu action. While no window is loaded yet
 * the target parks in {@link pendingDeepLink} for the next did-finish-load.
 * @param target - the parsed `dsh://open` target.
 */
function applyDeepLink(target: DeepLink): void {
  const win = firstWindow() ?? createWindow()
  focusWindow(win)
  const wins = liveWindows()
  if (wins.length === 0 || wins.some(candidate => candidate.webContents.isLoading())) {
    pendingDeepLink = target
    return
  }
  broadcastMenuAction(wins, { kind: 'deep-link-open', ...target })
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', (_event, argv) => {
    const deepLink = deepLinkFromArgv(argv)
    const target = deepLink === undefined ? null : parseDeepLink(deepLink)
    if (target !== null) applyDeepLink(target)
    else {
      const win = firstWindow() ?? createWindow()
      focusWindow(win)
    }
  })
  app.on('open-url', (event, url) => {
    event.preventDefault()
    const target = parseDeepLink(url)
    if (target !== null) applyDeepLink(target)
    else {
      const win = firstWindow() ?? createWindow()
      focusWindow(win)
    }
  })

  void app.whenReady().then(() => {
    app.setAppUserModelId('deepseek-ai.dsh')
    registerDeepLinkHandler()
    installCrashHandlers(harnessHome(), shellLogDir(), liveWindows)
    host.start()
    registerDesktopProtocol(host)
    const windowOf = (sender: Electron.WebContents): BrowserWindow | undefined =>
      liveWindows().find(win => win.webContents === sender)
    wireIpc(host, windowOf)
    // Downlink fan-out to every live window (each window owns its stream
    // subscriptions; a new window re-subscribes through its own renderer).
    host.subscribe('mux', (body) => {
      for (const win of liveWindows()) sendDownlink(win, 'mux', body)
    })
    host.subscribe('host', (body) => {
      for (const win of liveWindows()) sendDownlink(win, 'host', body)
    })
    host.onClosed(() => {
      for (const win of liveWindows()) sendHostClosed(win)
    })
    watchNotifications(host, liveWindows)
    const trayActions: TrayActions = {
      // Tray items that need the renderer broadcast a menu action; new-window
      // is main-side but the same affordance keeps one entry point.
      newSession: () => { broadcastMenuAction(liveWindows(), { kind: 'new-session' }) },
      openWorkspace: () => { broadcastMenuAction(liveWindows(), { kind: 'open-workspace' }) },
      restartHost: () => { host.restartHost() },
      quit: () => { void quit() },
    }
    createTray(trayActions)
    const checkForUpdates = installUpdater(shellLogDir(), liveWindows)
    installAppMenu(liveWindows, {
      newWindow: () => { createWindow() },
      restartHost: () => { host.restartHost() },
      exportDiagnostics: () => { void exportDiagnostics() },
      checkForUpdates: () => { void checkForUpdates() },
      quit: () => { void quit() },
    })
    createWindow()
    // Fixture-lane test hook: the e2e suite drives the diagnostic export from
    // the main process (native save dialogs are not DOM-reachable).
    if (process.env.DSH_DESKTOP_FIXTURE === '1') {
      (globalThis as unknown as Record<string, unknown>).__dshDesktopDiagnostics = {
        collect: (zipPath: string) => collectDiagnosticBundle(harnessHome(), zipPath),
      }
    }
  })

  app.on('before-quit', () => {
    quitting = true
    host.stop()
  })
}
