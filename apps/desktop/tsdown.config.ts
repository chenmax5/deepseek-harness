import { defineConfig } from 'tsdown'

/**
 * The desktop app ships two bundles: the ESM main process (window, protocol,
 * host lifecycle) and the CJS preload (sandboxed preloads are CJS-only).
 * Declarations come from `tsc -b` (dts: false), matching every package.
 * Electron stays external to both bundles; everything else (the shell's own
 * code and its runtime deps like electron-updater) is bundled in.
 */
export default defineConfig([
  {
    name: '@deepseek-ai/dsh-desktop/main',
    entry: ['lib/types/main/index.js'],
    outDir: 'lib',
    format: ['esm'],
    platform: 'node',
    target: 'es2024',
    fixedExtension: false,
    dts: false,
    clean: false,
    deps: { neverBundle: ['electron'] },
    outputOptions: {
      entryFileNames: 'main/index.js',
    },
  },
  {
    name: '@deepseek-ai/dsh-desktop/preload',
    entry: ['lib/types/preload/index.js'],
    outDir: 'lib',
    format: ['cjs'],
    platform: 'node',
    target: 'es2024',
    fixedExtension: false,
    dts: false,
    clean: false,
    deps: { neverBundle: ['electron'] },
    outputOptions: {
      entryFileNames: 'preload/index.cjs',
    },
  },
])
