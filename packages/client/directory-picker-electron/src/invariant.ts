/**
 * Package-owned invariant companion for `@deepseek-ai/dsh-client-directory-picker-electron`.
 * @module @deepseek-ai/dsh-client-directory-picker-electron/invariant
 */

import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-client-directory-picker-electron'

/** Cordis companion plugin name. */
export const name = 'client-directory-picker-electron-invariant'
/** Service required before the companion can register. */
export const inject = ['invariants']

/**
 * No runtime invariant: the backend's owned relationship is the one bridge
 * request per pick, asserted by the consumer-side pick contract; the plugin
 * registers nothing and holds no mutable relation to audit inside the tree.
 */
const install: InvariantInstaller = () => {}

/**
 * Register this package's invariant companion.
 * @param ctx - Cordis context carrying the invariant service.
 * @returns the installed registration's disposer after setup succeeds.
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
