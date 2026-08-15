/**
 * Auto-update wiring for the desktop shell: electron-updater against the
 * GitHub Releases channel configured in electron-builder.yml. A downloaded
 * update installs on quit; the menu's 「检查更新…」 item triggers a manual
 * check. The updater is inert outside packaged builds (dev has no
 * app-update.yml), reporting a dev-build notice instead.
 * @module @deepseek-ai/dsh-desktop/updater
 */

import { app, BrowserWindow, dialog } from 'electron'
import electronUpdater from 'electron-updater'
import { appendLog } from './logs.ts'

const { autoUpdater } = electronUpdater
import { reportForUpdate } from './updater-report.ts'

/**
 * Install the auto-update wiring and return the manual-check action.
 * @param logDir - the shell log directory.
 * @param windows - supplier of the live windows (dialog parents).
 * @returns the `checkForUpdates` action the menu item calls.
 */
export function installUpdater(
  logDir: string,
  windows: () => readonly BrowserWindow[],
): () => Promise<void> {
  if (app.isPackaged) {
    autoUpdater.autoDownload = true
    autoUpdater.on('checking-for-update', () => {
      appendLog(logDir, 'desktop.log', '[updater] checking for updates')
    })
    autoUpdater.on('update-available', (info) => {
      appendLog(logDir, 'desktop.log', `[updater] update available: ${info.version}`)
      const report = reportForUpdate('update-available', info.version)
      if (report !== undefined) void showReport(windows, report)
    })
    autoUpdater.on('update-not-available', (info) => {
      appendLog(logDir, 'desktop.log', `[updater] up to date (${info.version})`)
      const report = reportForUpdate('update-not-available', info.version)
      if (report !== undefined) void showReport(windows, report)
    })
    autoUpdater.on('error', (error) => {
      appendLog(logDir, 'desktop.log', `[updater] error: ${String(error)}`)
    })
    autoUpdater.on('update-downloaded', (info) => {
      appendLog(logDir, 'desktop.log', `[updater] downloaded ${info.version}; installing on quit`)
      const report = reportForUpdate('update-downloaded', info.version)
      if (report !== undefined) void showReport(windows, report)
    })
  }
  return async () => {
    if (!app.isPackaged) {
      void showReport(windows, {
        title: '检查更新',
        detail: '开发版本不检查更新；请使用打包安装版。',
      })
      return
    }
    try {
      await autoUpdater.checkForUpdates()
    } catch (error) {
      appendLog(logDir, 'desktop.log', `[updater] check failed: ${String(error)}`)
    }
  }
}

/** Show one report in a message box anchored to the first live window. */
async function showReport(
  windows: () => readonly BrowserWindow[],
  report: { title: string; detail: string },
): Promise<void> {
  const win = windows().find(candidate => !candidate.isDestroyed())
  const options = { type: 'info' as const, title: report.title, message: report.detail, buttons: ['确定'] }
  if (win === undefined) dialog.showMessageBox(options)
  else dialog.showMessageBox(win, options)
}
