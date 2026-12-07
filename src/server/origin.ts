const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(?::(\d{1,5}))?$/i
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

/**
 * Local-only guard for /api routes. Returns an error Response, or null to let the request through.
 * Blocks DNS rebinding (Host must be loopback), cross-site writes (Origin or Sec-Fetch-Site must be
 * same-origin) and "simple" cross-site requests (writes must be application/json).
 * The port is checked against PORT when that variable is set.
 */
export function checkLocalRequest(req: Request, port: string | undefined = process.env.PORT): Response | null {
  const reject = (code: string, message: string) =>
    Response.json({ error: { code, message } }, { status: 403 })

  const host = req.headers.get('host') ?? ''
  const m = LOOPBACK_HOST.exec(host)
  if (!m || (port && m[2] && m[2] !== port)) {
    return reject('bad-host', 'Panelsmith only answers on 127.0.0.1, localhost or [::1].')
  }
  if (!MUTATING.has(req.method)) return null

  const origin = req.headers.get('origin')
  if (origin !== null) {
    let originHost = ''
    try {
      originHost = new URL(origin).host
    } catch {
      // Falls through to the mismatch below.
    }
    if (originHost.toLowerCase() !== host.toLowerCase()) return reject('bad-origin', 'Cross-site requests are not allowed.')
  } else {
    const site = req.headers.get('sec-fetch-site')
    if (site !== null && site !== 'same-origin' && site !== 'none') {
      return reject('bad-origin', 'Cross-site requests are not allowed.')
    }
  }
  if (!(req.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) {
    return reject('bad-content-type', 'Send the request body as application/json.')
  }
  return null
}
