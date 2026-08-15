/**
 * Pure protocol helpers for the desktop page protocol — no electron imports,
 * so they are unit-testable under plain node.
 * @module @deepseek-ai/dsh-desktop/protocol-utils
 */

const MIME_BY_EXTENSION: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
}

/**
 * Inject the boot entry graph into index.html: `window.__DSH_BOOT__` as the
 * first script in <head>. `<` is escaped so plugin-controlled strings cannot
 * break out of the script element (mirror of the web carrier's index tap in
 * `@deepseek-ai/dsh-client-modules`; the duplication is a host/client
 * aggregate boundary and is pinned by the protocol tests).
 * @param html - the index.html source.
 * @param graph - the composed entry graph.
 * @returns the html with the graph script injected.
 */
export function injectBootGraph(html: string, graph: unknown): string {
  const json = JSON.stringify(graph).replaceAll('<', '\\u003c')
  const script = `<script>window.__DSH_BOOT__ = ${json}</script>`
  const head = html.indexOf('<head>')
  if (head !== -1) return `${html.slice(0, head + 6)}${script}${html.slice(head + 6)}`
  return `${script}${html}`
}

/**
 * Resolve the content type for a served path.
 * @param pathname - the request path.
 * @returns the mime type (octet-stream fallback for unknown extensions).
 */
export function contentTypeFor(pathname: string): string {
  const dot = pathname.lastIndexOf('.')
  const ext = dot === -1 ? '' : pathname.slice(dot)
  return MIME_BY_EXTENSION[ext] ?? 'application/octet-stream'
}
