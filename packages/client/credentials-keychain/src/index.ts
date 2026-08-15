/**
 * OS-keychain credential provider of the credential-reference seam
 * (`@deepseek-ai/dsh-credentials`): the provider-managed writable source is
 * the desktop shell's encrypted secret store, served by the Electron main
 * process (`safeStorage` — DPAPI on Windows, Keychain on macOS, libsecret on
 * Linux) over the desktop IPC bridge (`ctx.desktopBridge`). The desktop
 * profile mounts this provider in place of `dsh-credentials-local`; the
 * `.env`/file sources it shadows are gone by design — a desktop deployment's
 * secrets belong in the OS keychain, not a plaintext file.
 *
 * This package sits in the client group only because the bridge face it
 * consumes (`dsh-client-connection`) does — the plugin itself is host-side.
 * @module @deepseek-ai/dsh-client-credentials-keychain
 */

import {
  CredentialProvider,
  type CredentialInfo,
  type CredentialRef,
  type ResolvedCredential,
} from '@deepseek-ai/dsh-credentials'
import type { DesktopBridgeRequests } from '@deepseek-ai/dsh-client-connection'

/** Provider-defined source layer id reported by `resolve`/`describe`. */
const KEYCHAIN_SOURCE = 'keychain'

/**
 * The `ctx.credentials` OS-keychain implementation. All four operations route
 * through the desktop bridge to the Electron main process; the bridge is
 * resolved lazily per operation because sibling rows mount concurrently.
 * @param ctx - host plugin context carrying `desktopBridge` (provided by the
 * connection desktop transport).
 */
export default class KeychainCredentials extends CredentialProvider {
  /** The bridge face, resolved at operation time (a sibling row may mount after this one). */
  private bridge(): DesktopBridgeRequests {
    const bridge = this.ctx.get('desktopBridge')
    if (bridge === undefined) {
      throw new Error('credentials-keychain: desktopBridge service unavailable (desktop transport not mounted)')
    }
    return bridge
  }

  async resolve(ref: CredentialRef): Promise<ResolvedCredential | undefined> {
    const value = await this.bridge().request('keychain:get', { ref }) as string | null
    // The seam-wide rule: an empty stored value is absent everywhere.
    if (value === null || value === '') return undefined
    return { value, source: KEYCHAIN_SOURCE }
  }

  async describe(ref: CredentialRef): Promise<CredentialInfo> {
    const resolved = await this.resolve(ref)
    return {
      configured: resolved !== undefined,
      ...resolved === undefined ? {} : { source: resolved.source },
      writable: true,
    }
  }

  async set(ref: CredentialRef, value: string): Promise<void> {
    await this.bridge().request('keychain:set', { ref, value })
    this.notifyUpdated(ref)
  }

  async unset(ref: CredentialRef): Promise<void> {
    await this.bridge().request('keychain:delete', { ref })
    this.notifyUpdated(ref)
  }
}
