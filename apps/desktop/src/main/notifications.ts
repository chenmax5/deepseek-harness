/**
 * System notifications for the desktop shell: approval requests and completed
 * turns surface as OS notifications, observed directly on the host's mux
 * downlink (no renderer hop). Clicking focuses the app window.
 * @module @deepseek-ai/dsh-desktop/notifications
 */

import { BrowserWindow, Notification } from 'electron'
import type { HostProcess } from './host-process.ts'

/**
 * Watch the host's mux downlink and notify on approval requests and completed
 * turns.
 * @param host - the desktop-profile host.
 * @param windows - supplier of the live windows (click focuses the first).
 * @returns the unsubscribe.
 */
export function watchNotifications(
  host: HostProcess,
  windows: () => readonly BrowserWindow[],
): () => void {
  return host.subscribe('mux', (raw) => {
    const frame = raw as {
      payload?: {
        type?: string
        sessionId?: string
        event?: { type?: string; data?: { reason?: { kind?: string } } }
      }
    }
    const payload = frame.payload
    if (payload === undefined) return
    const focus = (): void => {
      const win = windows().find(candidate => !candidate.isDestroyed())
      if (win === undefined) return
      if (win.isMinimized()) win.restore()
      win.focus()
    }
    if (payload.type === 'approval/requested') {
      const notice = new Notification({
        title: 'DeepSeek Harness — 需要审批',
        body: '代理请求了一个需要你确认的操作。',
        silent: true,
      })
      notice.on('click', focus)
      notice.show()
      return
    }
    if (payload.type === 'session/event' && payload.event?.type === 'turn/end'
      && payload.event.data?.reason?.kind === 'completed') {
      const notice = new Notification({
        title: 'DeepSeek Harness — 任务完成',
        body: '代理已完成当前回合。',
        silent: true,
      })
      notice.on('click', focus)
      notice.show()
    }
  })
}
