/** File editor locale dictionary (the `editor` namespace). */

/** Simplified Chinese dictionary (the key-set source of truth). */
export const zh = {
  'view.editor': '编辑器',
  'tree.empty': '这个会话没有可浏览的工作区。',
  'editor.empty': '从左侧文件树选择一个文件。',
  'editor.dirty': '未保存',
  'editor.saved': '已保存',
  'editor.save': '保存',
  'editor.error': '文件操作失败',
  'tree.loading': '正在加载…',
} satisfies Record<string, string>

/** The dictionary key union. */
export type EditorKey = keyof typeof zh

/** English dictionary, key-locked to the Chinese source of truth. */
export const en = {
  'view.editor': 'Editor',
  'tree.empty': 'No browseable workspace in this session.',
  'editor.empty': 'Pick a file from the tree on the left.',
  'editor.dirty': 'Unsaved',
  'editor.saved': 'Saved',
  'editor.save': 'Save',
  'editor.error': 'File operation failed',
  'tree.loading': 'Loading…',
} satisfies Record<EditorKey, string>

/** The namespace this package owns. */
export const NS = 'editor'
