/**
 * Package-owned invariant companion for `@deepseek-ai/dsh-client-credentials-keychain`.
 * @module @deepseek-ai/dsh-client-credentials-keychain/invariant
 */

import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-client-credentials-keychain'

/** Cordis companion plugin name. */
export const name = 'client-credentials-keychain-invariant'
/** Service required before the companion can register. */
export const inject = ['invariants']

/**
 * No runtime invariant: the provider's owned relationship is the four
 * operations routed over the bridge, each asserted by the credential seam's
 * operation contracts; the plugin registers nothing and holds no mutable
 * relation to audit inside the tree.
 */
const install: InvariantInstaller = () => {}

/**
 * Register this package's invariant companion.
 * @param ctx - Cordis context carrying the invariant service.
 * @returns the installed registration's disposer after setup succeeds.
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
