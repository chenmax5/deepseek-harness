/**
 * Package-owned invariant companion for `@deepseek-ai/dsh-client-ui-desktop`.
 * @module @deepseek-ai/dsh-client-ui-desktop/invariant
 */

import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-client-ui-desktop'

/** Cordis companion plugin name. */
export const name = 'client-ui-desktop-invariant'
/** Service required before the companion can register. */
export const inject = ['invariants']

/**
 * No runtime invariant: the plugin is a shell-event listener over the api
 * client; its owned relationship is the action mapping, asserted by the
 * action unit tests, and it registers nothing and holds no mutable relation
 * to audit inside the tree.
 */
const install: InvariantInstaller = () => {}

/**
 * Register this package's invariant companion.
 * @param ctx - Cordis context carrying the invariant service.
 * @returns the installed registration's disposer after setup succeeds.
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
