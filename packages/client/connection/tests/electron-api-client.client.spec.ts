/**
 * Electron renderer carrier behavior: preload-bridge fetch wrapping, IPC
 * stream subscriptions with inbox semantics, abort/unsubscribe teardown, and
 * host-close propagation.
 */

import { describe, expect, it, vi } from 'vitest'
// RpcId rides the connection client face (leaf), never the apiproxy root: the
// root imports the host session service and would drag the host-side
// `sessions: SessionStore` Context augmentation into the client program.
import { RpcId } from '@deepseek-ai/dsh-client-connection/client'
import type { DesktopRendererBridge, DesktopStreamName } from '@deepseek-ai/dsh-host-apiproxy/api/desktop'
import { ElectronApiClient, electronBridgeFetch } from '../src/client/electron-api-client.ts'

interface SubscriberSet {
  add(listener: (body: unknown) => void): void
  delete(listener: (body: unknown) => void): void
  listeners: Set<(body: unknown) => void>
}

/** A fake preload bridge capturing subscriptions and host-close listeners. */
function fakeBridge(): {
  bridge: DesktopRendererBridge
  subscribers: Map<DesktopStreamName, SubscriberSet>
  closed: Set<() => void>
  push: (stream: DesktopStreamName, body: unknown) => void
  close: () => void
} {
  const subscribers = new Map<DesktopStreamName, SubscriberSet>()
  const closed = new Set<() => void>()
  const bridge: DesktopRendererBridge = {
    api: async (body) => {
      return {
        status: 200,
        body: JSON.stringify({
          type: 'server-response',
          rpcId: (body as { rpcId?: string }).rpcId ?? 'rpc',
          result: { ok: true, value: { items: [] } },
        }),
      }
    },
    subscribe: (stream, onFrame) => {
      let set = subscribers.get(stream)
      if (set === undefined) {
        set = {
          listeners: new Set(),
          add: (listener) => { set?.listeners.add(listener) },
          delete: (listener) => { set?.listeners.delete(listener) },
        }
        subscribers.set(stream, set)
      }
      set.add(onFrame)
      return () => { set.delete(onFrame) }
    },
    onClosed: (callback) => {
      closed.add(callback)
      return () => { closed.delete(callback) }
    },
    onMenuAction: () => () => {},
  }
  return {
    bridge,
    subscribers,
    closed,
    push: (stream, body) => {
      const set = subscribers.get(stream)
      if (set === undefined) return
      for (const listener of set.listeners) listener(body)
    },
    close: () => {
      for (const listener of [...closed]) listener()
    },
  }
}

describe('electronBridgeFetch', () => {
  it('wraps the gateway response into a fetch Response with the same status', async () => {
    const bridge: DesktopRendererBridge = {
      api: async () => ({ status: 200, body: '{"ok":true}' }),
      subscribe: () => () => {},
      onClosed: () => () => {},
      onMenuAction: () => () => {},
    }
    const response = await electronBridgeFetch(bridge, {
      method: 'POST',
      body: JSON.stringify({ type: 'client-request' }),
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true })
  })

  it('rejects a call without a JSON body', async () => {
    const bridge: DesktopRendererBridge = {
      api: async () => ({ status: 200, body: '{}' }),
      subscribe: () => () => {},
      onClosed: () => () => {},
      onMenuAction: () => () => {},
    }
    await expect(electronBridgeFetch(bridge, {})).rejects.toThrow('must carry a JSON body')
  })
})

describe('ElectronApiClient', () => {
  it('runs unary calls through the bridge and validates the response envelope', async () => {
    const { bridge } = fakeBridge()
    const client = new ElectronApiClient(bridge)
    const response = await client.sessions.list({})
    if (!response.result.ok) throw new Error('expected an ok result')
    expect(response.result.value).toEqual({ items: [] })
  })

  it('yields mux frames from the bridge subscription and fires onOpen', async () => {
    const { bridge, push, subscribers } = fakeBridge()
    const client = new ElectronApiClient(bridge)
    const controller = new AbortController()
    const opened = vi.fn()
    // Async-generator bodies are lazy: pull once so subscribe/onOpen run.
    const iterator = client.events.mux({}, controller.signal, opened)[Symbol.asyncIterator]()
    const pending = iterator.next()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(opened).toHaveBeenCalled()
    expect(subscribers.get('mux')).toBeDefined()
    const frame = {
      type: 'server-request',
      rpcId: RpcId('frame-1'),
      method: 'session/event',
      payload: { type: 'session/event', sessionId: 's', event: { type: 'session/title', data: { title: 't', messageSeqs: [], source: { kind: 'provider', provider: 'test' } }, time: 0, seq: 1 } },
    }
    push('mux', frame)
    const next = await pending
    expect(next.done).toBe(false)
    const value = next.value as { rpcId: string } | undefined
    expect(value?.rpcId).toBe('frame-1')
    controller.abort()
    await iterator.return?.()
  })

  it('ends the stream when the host channel closes', async () => {
    const { bridge, close } = fakeBridge()
    const client = new ElectronApiClient(bridge)
    const controller = new AbortController()
    const iterator = client.events.mux({}, controller.signal)[Symbol.asyncIterator]()
    const pending = iterator.next()
    await new Promise(resolve => setTimeout(resolve, 0))
    close()
    const next = await pending
    expect(next.done).toBe(true)
    controller.abort()
  })

  it('unsubscribes on abort', async () => {
    const { bridge, subscribers } = fakeBridge()
    const client = new ElectronApiClient(bridge)
    const controller = new AbortController()
    const iterator = client.events.mux({}, controller.signal)[Symbol.asyncIterator]()
    const pending = iterator.next()
    await new Promise(resolve => setTimeout(resolve, 0))
    const set = subscribers.get('mux')
    expect(set?.listeners.size ?? 0).toBeGreaterThan(0)
    controller.abort()
    await pending
    await iterator.return?.()
    expect(set?.listeners.size ?? 0).toBe(0)
  })
})
