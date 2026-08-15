/** Codebase reference locale dictionary (the `codebase` namespace). */

/** Simplified Chinese dictionary (the key-set source of truth). */
export const zh = {
  'entry.file': '文件',
  'entry.directory': '目录',
} satisfies Record<string, string>

/** The dictionary key union. */
export type CodebaseKey = keyof typeof zh

/** English dictionary, key-locked to the Chinese source of truth. */
export const en = {
  'entry.file': 'file',
  'entry.directory': 'directory',
} satisfies Record<CodebaseKey, string>

/** The namespace this package owns. */
export const NS = 'codebase'
