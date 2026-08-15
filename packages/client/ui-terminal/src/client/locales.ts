/** Terminal panel locale dictionary (the `terminal` namespace). */

/** Simplified Chinese dictionary (the key-set source of truth). */
export const zh = {
  'view.terminal': '终端',
  'panel.open': '打开终端',
  'panel.system': '系统终端',
  'panel.empty': '还没有终端——打开一个开始。',
  'panel.close': '关闭终端',
  'panel.error': '终端操作失败',
}

/** The dictionary key union. */
export type TerminalKey = keyof typeof zh

/** English dictionary, key-locked to the Chinese source of truth. */
export const en: Record<TerminalKey, string> = {
  'view.terminal': 'Terminal',
  'panel.open': 'Open terminal',
  'panel.system': 'System terminal',
  'panel.empty': 'No terminal yet — open one to start.',
  'panel.close': 'Close terminal',
  'panel.error': 'Terminal action failed',
}

/** The namespace this package owns. */
export const NS = 'terminal'
