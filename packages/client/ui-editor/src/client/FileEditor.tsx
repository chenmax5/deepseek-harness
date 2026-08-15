/**
 * Built-in file editor: a conversation view tab with a file tree sidebar and a
 * CodeMirror 6 editing surface. The tree lists one directory level at a time
 * through `host.listFiles` (expanding a directory fetches its children); a
 * file click reads it through `host.readFile` into the editor; Save writes the
 * current document through `host.writeFile` — the operator's Save is the
 * authorization, the same direct-write discipline as the diff-review path.
 * The session's workspace root is the session list's cwd canon.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { EditorView, keymap, lineNumbers } from '@codemirror/view'
import { EditorState } from '@codemirror/state'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { NS } from './locales.ts'
import type { EditorFilesApiFace, EditorListEntryWire } from './editor-face.ts'
import css from './FileEditor.module.css'

/** One loaded directory listing (absent until fetched). */
interface Listing {
  readonly path: string
  readonly entries: readonly EditorListEntryWire[]
}

/** Business face supplied by the slot registration: the host file-content api. */
export interface FileEditorInjected {
  readonly api: EditorFilesApiFace
}

/** Full props for the conversation file-editor view tab. */
export type FileEditorProps =
  FileEditorInjected & PropsRuntime<'conversation.view'> & PropsLocale<typeof NS>

/**
 * The file editor panel.
 * @param props - the file-content api, the session kit, and the locale seat.
 */
export function FileEditor({ api, sessionId, useSessions, t }: FileEditorProps) {
  const summaries = useSessions(state => state.byId)
  const cwd = summaries[sessionId]?.cwd

  const [listings, setListings] = useState<Readonly<Record<string, Listing>>>({})
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [activeFile, setActiveFile] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const savedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const fail = useCallback((cause: unknown): void => {
    setError(cause instanceof Error ? cause.message : String(cause))
  }, [])

  const loadDirectory = useCallback(async (dirPath: string): Promise<void> => {
    try {
      const response = await api.listFiles({ path: dirPath, ...(cwd !== undefined ? { cwd } : {}) }, new AbortController().signal)
      if (response.result.ok) {
        // Capture before the updater closure: property narrowing does not
        // persist into callbacks.
        const value = response.result.value
        setListings(previous => ({
          ...previous,
          [value.path]: {
            path: value.path,
            entries: value.entries,
          },
        }))
      } else {
        setError(response.result.error.message)
      }
    } catch (cause) {
      fail(cause)
    }
  }, [api, cwd, fail])

  // Fetch the workspace root listing on mount / cwd change.
  useEffect(() => {
    if (cwd === undefined) return
    void loadDirectory(cwd)
  }, [cwd, loadDirectory])

  const toggle = (dirPath: string): void => {
    setExpanded((previous) => {
      const next = new Set(previous)
      if (next.has(dirPath)) next.delete(dirPath)
      else next.add(dirPath)
      return next
    })
    if (listings[dirPath] === undefined) void loadDirectory(dirPath)
  }

  const openFile = useCallback(async (path: string): Promise<void> => {
    setError(null)
    try {
      const response = await api.readFile({ path, ...(cwd !== undefined ? { cwd } : {}) }, new AbortController().signal)
      if (!response.result.ok) {
        setError(response.result.error.message)
        return
      }
      setActiveFile(response.result.value.path)
      setDirty(false)
      setSaved(false)
      // The editor view is recreated by the activeFile effect; seed its doc.
      pendingDoc.current = response.result.value.content
    } catch (cause) {
      fail(cause)
    }
  }, [api, cwd, fail])
  const pendingDoc = useRef('')

  // Mount the CodeMirror view for the active file (recreated per file).
  useEffect(() => {
    if (activeFile === null || hostRef.current === null) return
    const view = new EditorView({
      state: EditorState.create({
        doc: pendingDoc.current,
        extensions: [
          lineNumbers(),
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          EditorView.lineWrapping,
          EditorView.updateListener.of((update) => {
            if (update.docChanged) setDirty(true)
          }),
        ],
      }),
      parent: hostRef.current,
    })
    viewRef.current = view
    return () => {
      view.destroy()
      viewRef.current = null
    }
  }, [activeFile])

  const save = useCallback(async (): Promise<void> => {
    if (activeFile === null) return
    setError(null)
    const text = viewRef.current?.state.doc.toString() ?? pendingDoc.current
    try {
      const response = await api.writeFile({
        path: activeFile,
        ...(cwd !== undefined ? { cwd } : {}),
        content: text,
      }, new AbortController().signal)
      if (!response.result.ok) {
        setError(response.result.error.message)
        return
      }
      pendingDoc.current = text
      setDirty(false)
      setSaved(true)
      if (savedTimer.current !== undefined) clearTimeout(savedTimer.current)
      savedTimer.current = setTimeout(() => { setSaved(false) }, 2_000)
    } catch (cause) {
      fail(cause)
    }
  }, [api, activeFile, cwd, fail])

  useEffect(() => () => {
    if (savedTimer.current !== undefined) clearTimeout(savedTimer.current)
  }, [])

  if (cwd === undefined) {
    return <div className={css.empty}>{t('tree.empty')}</div>
  }

  // Rows: the root listing plus every expanded directory's children.
  const rows = useMemo(() => {
    const out: Array<{ depth: number; entry: EditorListEntryWire }> = []
    const root = listings[cwd]
    if (root !== undefined) {
      for (const entry of root.entries) {
        out.push({ depth: 0, entry })
        if (entry.type === 'directory' && expanded.has(entry.path)) {
          const child = listings[entry.path]
          if (child !== undefined) {
            for (const childEntry of child.entries) out.push({ depth: 1, entry: childEntry })
          }
        }
      }
    }
    return out
  }, [listings, cwd, expanded])

  return (
    <div className={css.panel} data-editor-panel>
      <div className={css.tree} role="tree" aria-label="files">
        {rows.length === 0 && <div className={css.treeHint}>{t('tree.loading')}</div>}
        {rows.map(({ depth, entry }) => (
          <div
            key={entry.path}
            role="treeitem"
            aria-level={depth + 1}
            className={css.treeRow}
            style={{ paddingLeft: `${depth * 16 + 8}px` }}
            data-tree-entry
            data-kind={entry.type}
          >
            {entry.type === 'directory'
              ? (
                <button
                  type="button"
                  className={css.treeToggle}
                  aria-label={expanded.has(entry.path) ? 'Collapse' : 'Expand'}
                  onClick={() => { toggle(entry.path) }}
                >
                  {expanded.has(entry.path) ? '▾' : '▸'}
                </button>
              )
              : <span className={css.treeToggle} />}
            <button
              type="button"
              className={css.treeName}
              onClick={() => {
                if (entry.type === 'directory') toggle(entry.path)
                else void openFile(entry.path)
              }}
            >
              {entry.name}
            </button>
          </div>
        ))}
      </div>
      <div className={css.editorColumn}>
        <div className={css.toolbar}>
          <span className={css.path} data-editor-path>{activeFile ?? ''}</span>
          {dirty && <span className={css.dirty} data-editor-dirty>{t('editor.dirty')}</span>}
          {saved && <span className={css.saved} data-editor-saved>{t('editor.saved')}</span>}
          {activeFile !== null && (
            <button
              type="button"
              className={css.saveButton}
              disabled={!dirty}
              onClick={() => { void save() }}
            >
              {t('editor.save')}
            </button>
          )}
        </div>
        {activeFile === null
          ? <div className={css.editorEmpty}>{t('editor.empty')}</div>
          : <div ref={hostRef} className={css.editorHost} data-editor-host />}
        {error !== null && <div className={css.error} data-editor-error>{error}</div>}
      </div>
    </div>
  )
}
