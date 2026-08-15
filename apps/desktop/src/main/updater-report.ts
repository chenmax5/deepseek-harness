/**
 * Pure updater report vocabulary — no electron imports, so it is unit-testable
 * under plain node (the electron-updater module itself is not).
 * @module @deepseek-ai/dsh-desktop/updater-report
 */

/**
 * Decide what to surface for one updater event.
 * @param event - the electron-updater event name.
 * @param version - the involved version (available/downloaded/not-available).
 * @returns the report; `undefined` means log-only.
 */
export function reportForUpdate(
  event: string,
  version?: string,
): { title: string; detail: string } | undefined {
  switch (event) {
    case 'update-not-available':
      return { title: '检查更新', detail: '当前已是最新版本。' }
    case 'update-available':
      return { title: '检查更新', detail: `发现新版本 ${version ?? ''}，正在后台下载。` }
    case 'update-downloaded':
      return { title: '检查更新', detail: `新版本 ${version ?? ''} 已下载，重启后安装。` }
    default:
      return undefined
  }
}
