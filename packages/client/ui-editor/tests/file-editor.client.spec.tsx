// @vitest-environment jsdom
/** FileEditor: tree listing/open wiring, CodeMirror content render, no-cwd empty state, save gating. */

import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import type { SessionId, SessionListState } from '@deepseek-ai/dsh-client-runtime/client'
import { zh } from '../src/client/locales.ts'
import { FileEditor, type FileEditorProps } from '../src/client/FileEditor.tsx'
import type { EditorFilesApiFace } from '../src/client/editor-face.ts'

const sid = (id: string): SessionId => id as SessionId

const t = makeTranslate(zh, {})

/** In-memory file-content api double. */
function fakeApi() {
  const files = new Map<string, string>([['/f/src/main.ts', 'export const main = 1\n']])
  const children = new Map<string, Array<{ name: string; path: string; type: 'file' | 'directory'; hidden: boolean }>>([
    ['/f', [
      { name: 'src', path: '/f/src', type: 'directory', hidden: false },
      { name: 'README.md', path: '/f/README.md', type: 'file', hidden: false },
    ]],
    ['/f/src', [{ name: 'main.ts', path: '/f/src/main.ts', type: 'file', hidden: false }]],
  ])
  const calls: string[] = []
  const api: EditorFilesApiFace = {
    async readFile({ path }) {
      calls.push(`read:${path}`)
      const content = files.get(path)
      return content === undefined
        ? { result: { ok: false as const, error: { message: 'missing' } } }
        : { result: { ok: true as const, value: { path, content } } }
    },
    async writeFile({ path, content }) {
      calls.push(`write:${path}`)
      files.set(path, content)
      return { result: { ok: true as const, value: { path } } }
    },
    async listFiles({ path }) {
      calls.push(`list:${path}`)
      const entries = children.get(path)
      return entries === undefined
        ? { result: { ok: false as const, error: { message: 'missing' } } }
        : { result: { ok: true as const, value: { path, entries, truncated: false } } }
    },
  }
  return { api, calls }
}

function makeProps(api: EditorFilesApiFace): FileEditorProps {
  const state = {
    ids: [sid('s1')],
    byId: { [sid('s1')]: { id: sid('s1'), blank: false, cwd: '/f', updatedAt: 0 } },
    current: undefined,
    phase: 'ready',
  } as unknown as SessionListState
  return {
    api,
    sessionId: sid('s1'),
    useSessions: ((selector: (state: SessionListState) => unknown) =>
      selector(state)) as FileEditorProps['useSessions'],
    t,
  } as unknown as FileEditorProps
}

afterEach(cleanup)

describe('FileEditor', () => {
  it('lists the workspace root and expands a directory', async () => {
    const { api, calls } = fakeApi()
    const view = render(<FileEditor {...makeProps(api)} />)
    await waitFor(() => { expect(calls).toContain('list:/f') })
    expect(view.getByText('README.md')).toBeTruthy()
    fireEvent.click(view.getByText('src'))
    await waitFor(() => { expect(calls).toContain('list:/f/src') })
    expect(view.getByText('main.ts')).toBeTruthy()
  })

  it('opens a file into the CodeMirror surface', async () => {
    const { api, calls } = fakeApi()
    const view = render(<FileEditor {...makeProps(api)} />)
    await waitFor(() => { expect(view.getByText('README.md')).toBeTruthy() })
    fireEvent.click(view.getByText('src'))
    await waitFor(() => { expect(view.getByText('main.ts')).toBeTruthy() })
    fireEvent.click(view.getByText('main.ts'))
    await waitFor(() => { expect(calls).toContain('read:/f/src/main.ts') })
    const content = document.querySelector('.cm-content')
    expect(content?.textContent ?? '').toContain('export const main = 1')
    expect(view.queryByText('未保存')).toBeNull()
  })

  it('gates the save button until the document is dirty and shows the path', async () => {
    const { api } = fakeApi()
    const view = render(<FileEditor {...makeProps(api)} />)
    await waitFor(() => { expect(view.getByText('README.md')).toBeTruthy() })
    fireEvent.click(view.getByText('src'))
    await waitFor(() => { expect(view.getByText('main.ts')).toBeTruthy() })
    fireEvent.click(view.getByText('main.ts'))
    await waitFor(() => {
      expect(document.querySelector('[data-editor-path]')?.textContent).toBe('/f/src/main.ts')
    })
    const save = view.getByRole('button', { name: '保存' })
    expect(save.hasAttribute('disabled')).toBe(true)
  })

  it('shows the no-workspace hint when the session has no cwd', () => {
    const { api } = fakeApi()
    const state = {
      ids: [],
      byId: {},
      current: undefined,
      phase: 'ready',
    } as unknown as SessionListState
    const props = makeProps(api)
    const view = render(<FileEditor {...props} useSessions={
      ((selector: (state: SessionListState) => unknown) => selector(state)) as FileEditorProps['useSessions']
    } />)
    expect(view.getByText('这个会话没有可浏览的工作区。')).toBeTruthy()
  })
})
