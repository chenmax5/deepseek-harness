/**
 * Deep-link parsing and shell pure logic: the `dsh://` URL grammar and the
 * desktop-actions dispatch (unit-testable without Electron).
 */

import { describe, expect, it } from 'vitest'
import { parseDeepLink } from '../src/main/deep-link.ts'
import { runDesktopAction, type DesktopActions } from '../src/main/desktop-actions.ts'
import { reportForUpdate } from '../src/main/updater-report.ts'
import type { DesktopRequestMethod } from '@deepseek-ai/dsh-host-apiproxy/api/desktop'

function fakeActions(overrides: Partial<DesktopActions> = {}): DesktopActions {
  return {
    pickDirectory: async () => '/tmp/ws',
    keychainGet: async () => 'secret',
    keychainSet: async () => {},
    keychainDelete: async () => {},
    ...overrides,
  }
}

describe('parseDeepLink', () => {
  it('parses an open link with workspace and session', () => {
    expect(parseDeepLink('dsh://open?workspace=%2Ftmp%2Fws&session=s-1'))
      .toEqual({ workspace: '/tmp/ws', session: 's-1' })
  })

  it('rejects non-dsh schemes and unknown actions', () => {
    expect(parseDeepLink('https://example.com')).toBeNull()
    expect(parseDeepLink('dsh://other')).toBeNull()
  })
})

describe('runDesktopAction', () => {
  it('dispatches pickDirectory', async () => {
    const actions = fakeActions()
    await expect(runDesktopAction('pickDirectory', {}, actions)).resolves.toBe('/tmp/ws')
  })

  it('routes keychain rows with validation', async () => {
    const actions = fakeActions()
    await expect(runDesktopAction('keychain:get', { ref: 'X' }, actions)).resolves.toBe('secret')
    await expect(runDesktopAction('keychain:set', { ref: 'X', value: 'v' }, actions)).resolves.toBe(true)
    await expect(runDesktopAction('keychain:delete', { ref: 'X' }, actions)).resolves.toBe(true)
    await expect(runDesktopAction('keychain:get', {}, actions)).rejects.toThrow('ref')
  })

  it('rejects unknown methods at the dispatch boundary', async () => {
    await expect(runDesktopAction('nonsense' as DesktopRequestMethod, {}, fakeActions()))
      .rejects.toThrow('unknown desktop action')
  })
})

describe('reportForUpdate', () => {
  it('surfaces the three user-visible updater states', () => {
    expect(reportForUpdate('update-not-available')).toEqual({ title: '检查更新', detail: '当前已是最新版本。' })
    expect(reportForUpdate('update-available', '2.0.0')?.detail).toContain('2.0.0')
    expect(reportForUpdate('update-downloaded', '2.0.0')?.detail).toContain('2.0.0')
  })

  it('returns undefined for log-only events', () => {
    expect(reportForUpdate('checking-for-update')).toBeUndefined()
    expect(reportForUpdate('error')).toBeUndefined()
    expect(reportForUpdate('download-progress')).toBeUndefined()
  })
})
