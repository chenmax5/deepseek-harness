/**
 * Host child-process options: the desktop shell spawns the harness host as an
 * independent Node process whose console must never surface as a terminal
 * window in the packaged GUI (Windows CREATE_NO_WINDOW via `windowsHide`).
 */

import { describe, expect, it } from 'vitest'
import { hostForkOptions } from '../src/main/host-process.ts'

describe('hostForkOptions', () => {
  it('hides the child console on Windows and keeps ipc stdio', () => {
    expect(hostForkOptions('node')).toEqual({
      execPath: 'node',
      stdio: ['inherit', 'inherit', 'pipe', 'ipc'],
      windowsHide: true,
    })
  })

  it('passes through the DSH_HOST_NODE override', () => {
    expect(hostForkOptions('/custom/node').execPath).toBe('/custom/node')
  })
})
