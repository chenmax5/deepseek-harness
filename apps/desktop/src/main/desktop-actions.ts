/**
 * Native actions the desktop host requests from the Electron main process:
 * the directory chooser and the OS-keychain-backed secret store. Pure over
 * injected dependencies so the dispatch logic is unit-testable.
 * @module @deepseek-ai/dsh-desktop/desktop-actions
 */

import { dialog, safeStorage } from 'electron'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { DesktopRequestMethod } from '@deepseek-ai/dsh-host-apiproxy/api/desktop'

/** The native actions face the host's `desktop:request` messages dispatch to. */
export interface DesktopActions {
  /** Open the native directory chooser; null when the operator cancels. */
  pickDirectory(): Promise<string | null>
  /** Read one reference from the encrypted secret store; null when absent. */
  keychainGet(ref: string): Promise<string | null>
  /** Store one reference in the encrypted secret store. */
  keychainSet(ref: string, value: string): Promise<void>
  /** Remove one reference from the encrypted secret store. */
  keychainDelete(ref: string): Promise<void>
}

/** Encrypted secret store file shape: ref → base64 of the OS-encrypted value. */
type KeychainStore = Record<string, string>

function readKeychain(file: string): KeychainStore {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as KeychainStore
  } catch {
    return {}
  }
}

function writeKeychain(file: string, store: KeychainStore): void {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(store))
}

/**
 * Build the Electron-backed actions.
 * @param keychainFile - absolute path of the encrypted secret store.
 * @returns the actions face.
 */
export function electronDesktopActions(keychainFile: string): DesktopActions {
  return {
    async pickDirectory() {
      const result = await dialog.showOpenDialog({
        properties: ['openDirectory', 'createDirectory'],
      })
      if (result.canceled || result.filePaths.length === 0) return null
      return result.filePaths[0] ?? null
    },

    keychainGet(ref) {
      const entry = readKeychain(keychainFile)[ref]
      if (entry === undefined) return Promise.resolve(null)
      if (!safeStorage.isEncryptionAvailable()) {
        return Promise.reject(new Error('OS keychain encryption is unavailable on this system'))
      }
      return Promise.resolve(safeStorage.decryptString(Buffer.from(entry, 'base64')))
    },

    keychainSet(ref, value) {
      if (!safeStorage.isEncryptionAvailable()) {
        return Promise.reject(new Error('OS keychain encryption is unavailable on this system'))
      }
      const store = readKeychain(keychainFile)
      store[ref] = safeStorage.encryptString(value).toString('base64')
      writeKeychain(keychainFile, store)
      return Promise.resolve()
    },

    keychainDelete(ref) {
      const store = readKeychain(keychainFile)
      if (!(ref in store)) return Promise.resolve()
      Reflect.deleteProperty(store, ref)
      writeKeychain(keychainFile, store)
      return Promise.resolve()
    },
  }
}

/**
 * Dispatch one host-initiated desktop request to the actions face.
 * @param method - the closed action vocabulary row.
 * @param payload - the action's input.
 * @param actions - the native actions face.
 * @returns the action's value; `undefined` means cancelled/absent.
 */
export function runDesktopAction(
  method: DesktopRequestMethod,
  payload: unknown,
  actions: DesktopActions,
): Promise<unknown> {
  switch (method) {
    case 'pickDirectory':
      return actions.pickDirectory()
    case 'keychain:get': {
      const ref = (payload as { ref?: string }).ref
      if (typeof ref !== 'string' || ref === '') {
        return Promise.reject(new Error('keychain:get requires a string ref'))
      }
      return actions.keychainGet(ref)
    }
    case 'keychain:set': {
      const { ref, value } = payload as { ref?: string; value?: string }
      if (typeof ref !== 'string' || ref === '' || typeof value !== 'string' || value === '') {
        return Promise.reject(new Error('keychain:set requires a string ref and a non-empty value'))
      }
      return actions.keychainSet(ref, value).then(() => true)
    }
    case 'keychain:delete': {
      const ref = (payload as { ref?: string }).ref
      if (typeof ref !== 'string' || ref === '') {
        return Promise.reject(new Error('keychain:delete requires a string ref'))
      }
      return actions.keychainDelete(ref).then(() => true)
    }
    default:
      return Promise.reject(new Error(`unknown desktop action ${String(method)}`))
  }
}
