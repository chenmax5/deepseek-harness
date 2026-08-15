/**
 * Desktop page protocol pure logic: boot-graph injection (JSON escaping,
 * head placement) and content-type mapping. The protocol handler itself is
 * covered by the Playwright Electron smoke (it needs a real host process).
 */

import { describe, expect, it } from 'vitest'
import { contentTypeFor, injectBootGraph } from '../src/main/protocol-utils.ts'

describe('injectBootGraph', () => {
  it('injects the graph as the first script in <head>', () => {
    const html = '<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div></body></html>'
    const injected = injectBootGraph(html, { rev: 'r1', entries: [] })
    expect(injected).toContain('<script>window.__DSH_BOOT__ = {"rev":"r1","entries":[]}</script>')
    expect(injected.indexOf('__DSH_BOOT__')).toBeLessThan(injected.indexOf('<meta'))
    expect(injected).toContain('<div id="root"></div>')
  })

  it('escapes < in plugin-controlled strings so the script element cannot break out', () => {
    const html = '<head></head><body></body>'
    const injected = injectBootGraph(html, { rev: 'r', entries: [{ url: '</script><script>alert(1)</script>' }] })
    // The mirror of the web carrier escapes `<` only — enough to neuter any
    // `</script>`-style breakout. Exactly one raw closing tag survives: the
    // wrapper's own.
    expect((injected.match(/<\/script>/g) ?? []).length).toBe(1)
    expect(injected).toContain('\\u003c/script>')
  })

  it('prepends the script when <head> is absent (fixture pages)', () => {
    const injected = injectBootGraph('<body>bare</body>', { rev: 'r', entries: [] })
    expect(injected.startsWith('<script>window.__DSH_BOOT__')).toBe(true)
  })
})

describe('contentTypeFor', () => {
  it('maps known extensions and falls back to octet-stream', () => {
    expect(contentTypeFor('/assets/index.js')).toBe('text/javascript; charset=utf-8')
    expect(contentTypeFor('/assets/fonts/x.woff2')).toBe('font/woff2')
    expect(contentTypeFor('/assets/index.html')).toBe('text/html; charset=utf-8')
    expect(contentTypeFor('/assets/unknown.bin')).toBe('application/octet-stream')
  })
})
