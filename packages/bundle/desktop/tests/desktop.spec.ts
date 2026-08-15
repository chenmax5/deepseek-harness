/**
 * Desktop bundle patch composition: the overlay disables every web-only host
 * row by id and restates the connection row for the desktop transport, keeping
 * the rest of the web surface intact.
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import yaml from 'js-yaml'

interface PatchRow {
  id?: string
  name?: string
  disabled?: boolean
  inject?: string[]
  config?: Record<string, unknown>
  insert?: { id?: string; name?: string }[]
}

/** Parse the bundle patch into its flat row list (disables, restates; no inserts). */
function rows(): PatchRow[] {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const parsed = yaml.load(readFileSync(resolve(root, 'cordis.patch.yml'), 'utf8'))
  if (!Array.isArray(parsed)) throw new TypeError('desktop patch must parse to a patch list')
  return parsed as PatchRow[]
}

describe('desktop-app bundle patch', () => {
  it('declares the patch and mounts nothing as a plugin', () => {
    const root = fileURLToPath(new URL('..', import.meta.url))
    const manifest = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as {
      dsh?: { bundle?: { patch?: string } }
    }
    expect(manifest.dsh?.bundle?.patch).toBe('./cordis.patch.yml')
  })

  it('disables every web-only host row by id', () => {
    const flat = rows()
    const disabled = new Set(flat.filter(row => row.disabled === true).map(row => row.id))
    // The rows the web surface owns and the desktop carrier replaces.
    for (const id of ['webserver', 'web-startup', 'web-runtime', 'client-hmr', 'hmr', 'directory-picker', 'credentials']) {
      expect(disabled.has(id), `${id} must be disabled`).toBe(true)
    }
    // Nothing else is disabled: the rest of the web surface stays.
    expect(disabled.size).toBe(7)
  })

  it('inserts the electron picker, keychain credentials, desktop browser plugin, terminal panel, codebase reference, and file editor', () => {
    const flat = rows()
    const inserts = flat.flatMap(row => row.insert ?? [])
    expect(inserts).toContainEqual({ id: 'directory-picker-electron', name: '@deepseek-ai/dsh-client-directory-picker-electron' })
    expect(inserts).toContainEqual({ id: 'credentials-keychain', name: '@deepseek-ai/dsh-client-credentials-keychain' })
    expect(inserts).toContainEqual({ id: 'ui-desktop', name: '@deepseek-ai/dsh-client-ui-desktop' })
    expect(inserts).toContainEqual({ id: 'ui-terminal', name: '@deepseek-ai/dsh-client-ui-terminal' })
    expect(inserts).toContainEqual({ id: 'ui-codebase', name: '@deepseek-ai/dsh-client-ui-codebase' })
    expect(inserts).toContainEqual({ id: 'ui-editor', name: '@deepseek-ai/dsh-client-ui-editor' })
  })

  it('restates the connection row for the desktop transport without webRuntime', () => {
    const flat = rows()
    const connection = flat.find(row => row.id === 'connection')
    expect(connection?.config?.transport).toBe('desktop')
    expect(connection?.config?.trustedHosts).toEqual([])
    // The web-app layer injected webRuntime; the desktop profile has none.
    expect(connection?.inject ?? []).toEqual([])
    // An id-targeted patch overrides config/inject only: the row's name comes
    // from the web-app layer's insert, so a name here would be a duplicate.
    expect(connection?.name).toBeUndefined()
    // The bundle still depends on the package, so the composed row stays
    // resolvable through the profile's dependency closure.
    const root = fileURLToPath(new URL('..', import.meta.url))
    const manifest = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>
    }
    expect(manifest.dependencies?.['@deepseek-ai/dsh-client-connection']).toBeDefined()
  })

  it('uses only id-targeted disables/restatements plus the six desktop inserts', () => {
    const flat = rows()
    const inserts = flat.filter(row => row.id === undefined)
    // Exactly six insert rows (electron picker, keychain, ui-desktop,
    // ui-terminal, ui-codebase, ui-editor); everything else is an id-targeted
    // patch.
    expect(inserts).toHaveLength(6)
    expect(inserts.every(row => row.insert?.length === 1)).toBe(true)
  })
})
