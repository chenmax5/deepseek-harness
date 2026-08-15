/**
 * @deepseek-ai/dsh-desktop-app — the Electron-desktop bundle. The bundle patch
 * (`cordis.patch.yml`, declared by the `dsh.bundle.patch` manifest field) is
 * the whole contribution: it stacks the desktop transport over the web-app
 * surface and disables the web-only host rows. This plugin face exists so the
 * bundle follows the every-package-is-a-plugin convention; it mounts nothing —
 * the desktop host glue lives in the connection package's desktop transport
 * (`@deepseek-ai/dsh-client-connection`, transport: desktop), and the Electron
 * shell itself is `@deepseek-ai/dsh-desktop`.
 * @module @deepseek-ai/dsh-desktop-app
 */

/** Stable Cordis plugin name. */
export const name = 'desktop-app'

/** Provides no host-side behavior: the bundle is a pure patch layer. */
export function apply(): void {}
