/**
 * The desktop page protocol (`dsh-app://`): serves the built web frontend and
 * the client-plugin bundles with no HTTP server and no port. The renderer's
 * API traffic never reaches this handler — `ElectronApiClient` routes every
 * `ClientRequest` over IPC — so the protocol serves only static assets, the
 * boot graph (injected into index.html like the web carrier's index tap), and
 * the `/plugins/*` bundles the client module loader fetches.
 * @module @deepseek-ai/dsh-desktop/protocol
 */

import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join, normalize, sep } from 'node:path'
import { protocol } from 'electron'
import type { HostProcess } from './host-process.ts'
import { contentTypeFor, injectBootGraph } from './protocol-utils.ts'

/** The page scheme; registered privileged (standard origin, fetch, CORS) before app ready. */
export const DESKTOP_SCHEME = 'dsh-app'

/** Resolve the built frontend dist index through the package exports, failing loud when unbuilt. */
function resolveDistIndex(): string {
  const require = createRequire(import.meta.url)
  try {
    return require.resolve('@deepseek-ai/dsh-web-frontend/dist/index.html')
  } catch {
    throw new Error('desktop: frontend dist not built; run `pnpm run build:web` from the repository root first')
  }
}

/**
 * Register the `dsh-app://` protocol handler against a host process.
 * Call after `app.whenReady()` (the scheme itself is registered privileged
 * before ready — see the desktop app entry).
 * @param host - the desktop-profile host serving the boot graph and bundles.
 */
export function registerDesktopProtocol(host: HostProcess): void {
  // dirname of the built index.html: the dist root. (fileURLToPath(new URL('.', path))
  // would treat a Windows path as a URL base — use path semantics instead.)
  const distRoot = dirname(resolveDistIndex())
  protocol.handle(DESKTOP_SCHEME, async (request) => {
    const url = new URL(request.url)
    if (url.hostname !== 'app') return new Response('unknown dsh-app host', { status: 404 })
    const pathname = url.pathname
    try {
      if (pathname === '/' || pathname === '/index.html') {
        const html = await readFile(join(distRoot, 'index.html'), 'utf8')
        const graph = await host.fetchBootGraph()
        if (graph === undefined) return new Response('dsh host unavailable', { status: 503 })
        return new Response(injectBootGraph(html, graph), {
          headers: { 'content-type': contentTypeFor('.html') },
        })
      }
      if (pathname.startsWith('/plugins/')) {
        // The web carrier's suffix contract: '/client.js' and '/client.js.map'
        // (the leading slash keeps the id free of the subpath).
        const mapSuffix = '/client.js.map'
        const bundleSuffix = '/client.js'
        const isSourceMap = pathname.endsWith(mapSuffix)
        const suffix = isSourceMap ? mapSuffix : bundleSuffix
        if (!pathname.endsWith(suffix)) return new Response('not found', { status: 404 })
        const id = pathname.slice('/plugins/'.length, -suffix.length)
        const bundle = await host.bundle(id, isSourceMap)
        if (bundle === null) return new Response('bundle not found', { status: 404 })
        const body = Buffer.from(bundle, 'base64')
        return new Response(body, {
          headers: {
            'content-type': isSourceMap ? 'application/json; charset=utf-8' : 'text/javascript; charset=utf-8',
            'cache-control': 'no-cache',
          },
        })
      }
      const filePath = normalize(join(distRoot, pathname))
      // Path-traversal fence: every served file must stay under the dist root.
      if (!filePath.startsWith(distRoot) && !(sep === '\\' && filePath.toLowerCase().startsWith(distRoot.toLowerCase()))) {
        return new Response('forbidden', { status: 403 })
      }
      const body = await readFile(filePath)
      return new Response(body, { headers: { 'content-type': contentTypeFor(pathname) } })
    } catch {
      return new Response('not found', { status: 404 })
    }
  })
}
