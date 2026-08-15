/**
 * Electron directory-chooser backend of the directory-picker seam
 * (`@deepseek-ai/dsh-host-directory-picker`): registers `ctx.directoryPicker`
 * with the `native` capability, opening the Electron main process's own
 * directory dialog over the desktop IPC bridge (`ctx.desktopBridge`). The
 * desktop shell (`@deepseek-ai/dsh-desktop`) serves the `pickDirectory`
 * action; only viable when the operator sits at the host's screen, which a
 * desktop deployment always is. The desktop profile mounts this backend in
 * place of the webserver-bound auto chooser and the OS-command native backend.
 *
 * This package sits in the client group only because the bridge face it
 * consumes (`dsh-client-connection`) does — the plugin itself is host-side.
 * @module @deepseek-ai/dsh-client-directory-picker-electron
 */

import type { Context } from '@deepseek-ai/cordis'
import { DirectoryPicker } from '@deepseek-ai/dsh-host-directory-picker'
import type { DirectoryPickerCapability } from '@deepseek-ai/dsh-host-directory-picker'
// Type-only: pulls the `ctx.desktopBridge` Context merge declared by the
// desktop IPC protocol leaf.
import type { DesktopBridgeRequests } from '@deepseek-ai/dsh-host-apiproxy/api/desktop'

/**
 * The `ctx.directoryPicker` Electron-native implementation: one stable
 * `native` capability whose picks route through the desktop bridge. The
 * bridge is resolved lazily per pick because sibling rows mount concurrently.
 * @param ctx - host plugin context carrying `desktopBridge` (provided by the
 * connection desktop transport).
 */
export default class ElectronDirectoryPicker extends DirectoryPicker {
  private readonly nativeCapability: DirectoryPickerCapability

  constructor(ctx: Context) {
    super(ctx)
    this.nativeCapability = {
      kind: 'native',
      // The AbortSignal cannot cross the IPC boundary in v1; a cancelled
      // caller waits for the operator. Recorded in the phase-1 agent note.
      /* v8 ignore next -- pure forward to the bridge; the dialog opens in the Electron main process */
      pick: () => this.pickWith(),
    }
  }

  /** Route one pick through the bridge request face (resolved per call). */
  private pickWith(): Promise<string | null> {
    const bridge: DesktopBridgeRequests | undefined = this.ctx.get('desktopBridge')
    if (bridge === undefined) {
      return Promise.reject(new Error('directory-picker-electron: desktopBridge service unavailable (desktop transport not mounted)'))
    }
    return bridge.request('pickDirectory', {}).then(value => value as string | null)
  }

  capability(): DirectoryPickerCapability {
    return this.nativeCapability
  }
}
