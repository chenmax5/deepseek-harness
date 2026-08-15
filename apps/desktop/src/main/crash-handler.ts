/**
 * Crash handling for the desktop shell: Electron crash reporter (dumps under
 * the harness home, no upload), render-process-gone recovery (reload the
 * crashed window), and child-process-gone logging (the host's own restart is
 * owned by HostProcess; this layer records the event). Every event is written
 * to the shell log so a support bundle carries the failure trail.
 * @module @deepseek-ai/dsh-desktop/crash-handler
 */

import { app, BrowserWindow, crashReporter } from 'electron'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { appendLog } from './logs.ts'

/** Crash event details for one process gone. */
interface GoneDetails {
  reason: string
  exitCode: number
  serviceName?: string
  name?: string
}

/**
 * Install the crash reporter and the gone-event handlers.
 * @param homeDir - the harness home (crash dumps land under `<home>/crashes`).
 * @param logDir - the shell log directory.
 * @param liveWindows - supplier of the current live windows (reload targets).
 */
export function installCrashHandlers(
  homeDir: string,
  logDir: string,
  liveWindows: () => readonly BrowserWindow[],
): void {
  // Route crash dumps under the harness home (default is app userData). The
  // directory must exist before the reporter starts (M3-A: the installer does
  // not create it; the app owns the path).
  const crashesDir = join(homeDir, 'crashes')
  mkdirSync(crashesDir, { recursive: true })
  app.setPath('crashDumps', crashesDir)
  crashReporter.start({
    productName: 'DeepSeek Harness',
    submitURL: '',
    uploadToServer: false,
  })
  app.on('render-process-gone', (_event, webContents, details) => {
    const summary = `render-process-gone reason=${details.reason} exitCode=${details.exitCode}`
    appendLog(logDir, 'desktop.log', `[crash] ${summary}`)
    console.error(`[desktop] ${summary}`)
    if (details.reason === 'clean-exit') return
    // Recover by reloading every live window whose renderer died; the
    // renderer re-establishes the connection with the (restarted) host.
    const crashed = liveWindows().filter(win => win.webContents === webContents)
    if (crashed.length === 0) return
    for (const win of crashed) {
      if (!win.isDestroyed()) win.reload()
    }
  })
  app.on('child-process-gone', (_event, details: GoneDetails) => {
    const where = details.serviceName ?? details.name ?? 'child'
    const summary = `child-process-gone service=${where} reason=${details.reason} exitCode=${details.exitCode}`
    appendLog(logDir, 'desktop.log', `[crash] ${summary}`)
    console.error(`[desktop] ${summary}`)
  })
}
