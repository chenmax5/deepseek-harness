/**
 * Desktop transport (host side) behavior: IPC protocol handling, gateway
 * relay semantics (invalid envelopes echo a bad-request, missing services fail
 * loud), downlink pump dedup, and teardown. The channel is injected as an
 * in-memory fake — the bridge must never touch the process IPC channel it runs
 * under (vitest owns it).
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { RpcId } from '@deepseek-ai/dsh-host-apiproxy'
import type { ApiProxy, ServerResponse } from '@deepseek-ai/dsh-host-apiproxy/api'
import type { DesktopHostMessage, DesktopMainMessage } from '@deepseek-ai/dsh-host-apiproxy/api/desktop'
import { DesktopBridge, type DesktopChannel } from '../src/desktop-bridge.ts'

/** An in-memory channel; the fake is itself the parent, so no process mocks. */
function fakeChannel(): {
  channel: DesktopChannel
  sent: DesktopHostMessage[]
  emit: (message: DesktopMainMessage) => void
} {
  const sent: DesktopHostMessage[] = []
  const listeners = new Set<(message: DesktopMainMessage) => void>()
  return {
    channel: {
      available: true,
      send: (message) => { sent.push(message) },
      onMessage: (listener) => {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      },
    },
    sent,
    emit: (message) => {
      for (const listener of [...listeners]) listener(message)
    },
  }
}

/** A hand-built ctx with an optional loader, apiProxy, and clientModules. */
function makeCtx(options: {
  loader?: { await(): Promise<void> }
  apiProxy?: ApiProxy
  clientModules?: { graph(): unknown; clientPath(id: string): string | undefined }
}): Context {
  const ctx = new Context()
  if (options.loader !== undefined) ctx.provide('loader', options.loader as never)
  if (options.apiProxy !== undefined) ctx.provide('apiProxy', options.apiProxy as never)
  if (options.clientModules !== undefined) ctx.provide('clientModules', options.clientModules as never)
  return ctx
}

describe('DesktopBridge', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('throws when the channel has no parent', () => {
    const channel: DesktopChannel = {
      available: false,
      send: () => {},
      onMessage: () => () => {},
    }
    expect(() => new DesktopBridge(new Context(), channel)).toThrow('requires an IPC parent process')
  })

  it('announces ready immediately when no loader exists', () => {
    const { channel, sent } = fakeChannel()
    const bridge = new DesktopBridge(makeCtx({}), channel)
    expect(sent).toContainEqual({ type: 'ready' })
    bridge.dispose()
  })

  it('announces ready only after the loader tree settles', async () => {
    const { channel, sent } = fakeChannel()
    let release: () => void
    const settlement = new Promise<void>((resolve) => { release = resolve })
    const ctx = makeCtx({ loader: { await: () => settlement } })
    const bridge = new DesktopBridge(ctx, channel)
    expect(sent).toEqual([])
    release!()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(sent).toContainEqual({ type: 'ready' })
    bridge.dispose()
  })

  it('echoes a bad-request ServerResponse for an invalid envelope, reusing the raw rpcId', () => {
    const { channel, sent, emit } = fakeChannel()
    const bridge = new DesktopBridge(makeCtx({}), channel)
    // A malformed envelope: the method field is missing entirely.
    emit({ type: 'api', id: 'call-1', body: { type: 'client-request', rpcId: 'raw-id', payload: {} } })
    const response = sent.find(message => message.type === 'api:response' && message.id === 'call-1')
    expect(response?.type).toBe('api:response')
    const parsed = JSON.parse((response as { body: string }).body) as ServerResponse
    expect(parsed.type).toBe('server-response')
    expect(parsed.rpcId).toBe('raw-id')
    if (!parsed.result.ok) {
      expect(parsed.result.error.code).toBe('bad-request')
    } else {
      throw new Error('expected a bad-request result')
    }
    bridge.dispose()
  })

  it('fails an api request with a typed error when the gateway is unavailable', () => {
    const { channel, sent, emit } = fakeChannel()
    const bridge = new DesktopBridge(makeCtx({}), channel)
    emit({
      type: 'api',
      id: 'call-2',
      body: {
        type: 'client-request',
        rpcId: RpcId('rpc-2'),
        method: 'session.list',
        payload: {},
      },
    })
    const response = sent.find(message => message.type === 'api:response' && message.id === 'call-2')
    const parsed = JSON.parse((response as { body: string }).body) as ServerResponse
    if (!parsed.result.ok) {
      expect(parsed.result.error.code).toBe('internal')
      expect(parsed.result.error.message).toBe('api gateway unavailable')
    } else {
      throw new Error('expected an internal error result')
    }
    bridge.dispose()
  })

  it('routes a valid envelope through the gateway and echoes the response text', async () => {
    const { channel, sent, emit } = fakeChannel()
    const fakeApi = {
      sessions: {
        list: async () => ({
          rpcId: RpcId('rpc-3'),
          result: { ok: true as const, value: { items: [] } },
        }),
      },
    } as unknown as ApiProxy
    const ctx = makeCtx({ apiProxy: fakeApi })
    const bridge = new DesktopBridge(ctx, channel)
    emit({
      type: 'api',
      id: 'call-3',
      body: {
        type: 'client-request',
        rpcId: RpcId('rpc-3'),
        method: 'session.list',
        payload: {},
      },
    })
    await new Promise(resolve => setTimeout(resolve, 0))
    const response = sent.find(message => message.type === 'api:response' && message.id === 'call-3')
    expect(response?.type).toBe('api:response')
    expect((response as { status: number }).status).toBe(200)
    const parsed = JSON.parse((response as { body: string }).body) as ServerResponse
    expect(parsed.rpcId).toBe('rpc-3')
    expect(parsed.result).toEqual({ ok: true, value: { items: [] } })
    bridge.dispose()
  })

  it('answers boot pulls with the composed graph', async () => {
    const { channel, sent, emit } = fakeChannel()
    const graph = { rev: 'abc', entries: [] }
    const ctx = makeCtx({
      clientModules: {
        graph: () => graph,
        clientPath: id => id === 'pkg-x' ? '/virtual/pkg-x/client.js' : undefined,
      },
    })
    const bridge = new DesktopBridge(ctx, channel)
    emit({ type: 'boot' })
    const boot = sent.find(message => message.type === 'boot:response')
    expect(boot?.type).toBe('boot:response')
    expect((boot as { body: unknown }).body).toBe(graph)
    bridge.dispose()
  })

  it('answers bundle pulls with base64 and unknown ids with null', async () => {
    const { channel, sent, emit } = fakeChannel()
    const dir = mkdtempSync(join(tmpdir(), 'dsh-bridge-'))
    const bundlePath = join(dir, 'client.js')
    writeFileSync(bundlePath, 'window.__ModuleLoader__ = 1\n')
    const ctx = makeCtx({
      clientModules: {
        graph: () => ({ rev: 'r', entries: [] }),
        clientPath: id => id === 'pkg-x' ? bundlePath : undefined,
      },
    })
    const bridge = new DesktopBridge(ctx, channel)
    emit({ type: 'bundle', id: 'pkg-x' })
    emit({ type: 'bundle', id: 'missing' })
    await vi.waitFor(() => {
      const response = sent.find(message => message.type === 'bundle:response' && message.id === 'pkg-x')
      expect(response?.type).toBe('bundle:response')
    })
    const pkgResponse = sent.find(message => message.type === 'bundle:response' && message.id === 'pkg-x')
    expect((pkgResponse as { body: string }).body).toBe(Buffer.from('window.__ModuleLoader__ = 1\n').toString('base64'))
    expect(sent).toContainEqual({ type: 'bundle:response', id: 'missing', map: false, body: null })
    bridge.dispose()
    rmSync(dir, { recursive: true, force: true })
  })

  it('dedupes downlink pumps per stream and tears them down on dispose', async () => {
    const { channel, emit } = fakeChannel()
    const neverEnding = async function* (signal?: AbortSignal): AsyncGenerator<never> {
      while (signal?.aborted !== true) await new Promise(resolve => setTimeout(resolve, 5))
    }
    const events = {
      mux: vi.fn(neverEnding),
      host: vi.fn(neverEnding),
    }
    const ctx = makeCtx({ apiProxy: { events } as unknown as ApiProxy })
    const bridge = new DesktopBridge(ctx, channel)
    emit({ type: 'subscribe', stream: 'mux' })
    emit({ type: 'subscribe', stream: 'mux' })
    emit({ type: 'subscribe', stream: 'host' })
    // The inject fiber loads on its own scheduling; poll instead of assuming
    // one event-loop turn.
    await vi.waitFor(() => {
      expect(events.mux).toHaveBeenCalledTimes(1)
      expect(events.host).toHaveBeenCalledTimes(1)
    })
    bridge.dispose()
    await new Promise(resolve => setTimeout(resolve, 0))
  })

  it('rejects unknown message types loudly', () => {
    const { channel, sent, emit } = fakeChannel()
    const bridge = new DesktopBridge(makeCtx({}), channel)
    emit({ type: 'nonsense' } as unknown as DesktopMainMessage)
    const error = sent.find((message): message is Extract<DesktopHostMessage, { type: 'error' }> =>
      message.type === 'error')
    expect(error?.type).toBe('error')
    expect(error?.id).toBe('protocol')
    expect(error?.message).toContain('nonsense')
    bridge.dispose()
  })

  it('sends desktop requests and resolves on the matching response', async () => {
    const { channel, sent, emit } = fakeChannel()
    const bridge = new DesktopBridge(makeCtx({}), channel)
    const pending = bridge.request('pickDirectory', {})
    const request = sent.find((message): message is Extract<DesktopHostMessage, { type: 'desktop:request' }> =>
      message.type === 'desktop:request')
    expect(request?.method).toBe('pickDirectory')
    emit({ type: 'desktop:response', id: request!.id, ok: true, value: '/tmp/ws' })
    await expect(pending).resolves.toBe('/tmp/ws')
    bridge.dispose()
  })

  it('rejects a desktop request on a failed response and rejects pending on dispose', async () => {
    const { channel, sent, emit } = fakeChannel()
    const bridge = new DesktopBridge(makeCtx({}), channel)
    const failed = bridge.request('keychain:get', { ref: 'X' })
    const failedRequest = sent.find((message): message is Extract<DesktopHostMessage, { type: 'desktop:request' }> =>
      message.type === 'desktop:request')
    emit({ type: 'desktop:response', id: failedRequest!.id, ok: false, error: 'nope' })
    await expect(failed).rejects.toThrow('nope')

    const pending = bridge.request('keychain:set', { ref: 'X', value: 'v' })
    bridge.dispose()
    await expect(pending).rejects.toThrow('disposed')
  })
})
