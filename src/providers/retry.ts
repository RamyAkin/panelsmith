export type ProviderErrorKind =
  | 'auth'
  | 'quota'
  | 'rate-limit'
  | 'model-not-found'
  | 'safety-block'
  | 'bad-request'
  | 'bad-response'
  | 'server'
  | 'network'

/** A provider failure the UI can show. `message` never contains request headers or keys. */
export class ProviderError extends Error {
  constructor(
    public readonly kind: ProviderErrorKind,
    public readonly provider: string,
    message: string,
    public readonly status?: number,
    public readonly retryAfterMs?: number,
  ) {
    super(message)
    this.name = 'ProviderError'
  }
}

export interface HttpOptions {
  /** Defaults to the global fetch, looked up at call time. */
  fetch?: typeof fetch
  /** Defaults to a real timer. Tests pass a stub. */
  sleep?: (ms: number) => Promise<void>
  /** Total tries, first one included. Default 3. */
  maxAttempts?: number
}

const KEY_LIKE = /\b(sk-[A-Za-z0-9_-]{4,}|AIza[A-Za-z0-9_-]{8,})[A-Za-z0-9_*.-]*/g
const MAX_BACKOFF_MS = 30_000
const REQUEST_TIMEOUT_MS = 180_000

function apiMessage(body: string): string {
  let msg = body
  try {
    const j = JSON.parse(body) as { error?: { message?: unknown } | string; message?: unknown }
    const e = j.error
    const m = typeof e === 'string' ? e : (e?.message ?? j.message)
    if (typeof m === 'string') msg = m
  } catch {
    // not JSON, use the text as is
  }
  return msg.replace(KEY_LIKE, '[redacted]').replace(/\s+/g, ' ').trim().slice(0, 300)
}

function retryAfter(headers: Headers): number | undefined {
  const s = Number(headers.get('retry-after'))
  return Number.isFinite(s) && s > 0 ? Math.min(s * 1000, MAX_BACKOFF_MS) : undefined
}

export function classifyHttpError(provider: string, status: number, body: string, headers = new Headers()): ProviderError {
  const msg = apiMessage(body)
  const text = `${body}`.toLowerCase()
  let kind: ProviderErrorKind
  if (status === 401 || status === 403 || /api key not valid|api_key_invalid|invalid x-api-key/.test(text)) kind = 'auth'
  else if (status === 402 || /credit balance is too low/.test(text)) kind = 'quota'
  else if (status === 404) kind = 'model-not-found'
  else if (status === 429) {
    kind = /insufficient_quota|billing|limit: 0|credit balance|out of credits|exceeded your current quota.*plan/.test(text)
      ? 'quota'
      : 'rate-limit'
  } else if (status >= 500) kind = 'server'
  else if (/safety|blocked|content_filter|content policy|prohibited|moderation/.test(text)) kind = 'safety-block'
  else if (/model.*(not found|does not exist|not supported|unavailable)|invalid model/.test(text)) kind = 'model-not-found'
  else kind = 'bad-request'
  return new ProviderError(kind, provider, `${provider}: ${kind} (HTTP ${status}): ${msg}`, status, retryAfter(headers))
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** Sends the request, retrying 429 (rate limit only) and 5xx and network errors with backoff. Returns parsed JSON. */
export async function requestJson(
  provider: string,
  url: string,
  init: RequestInit,
  opts: HttpOptions = {},
): Promise<unknown> {
  const doFetch = opts.fetch ?? globalThis.fetch
  const sleep = opts.sleep ?? defaultSleep
  const max = opts.maxAttempts ?? 3
  let last: ProviderError | undefined
  for (let attempt = 1; attempt <= max; attempt++) {
    try {
      const res = await doFetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
      if (res.ok) {
        try {
          return await res.json()
        } catch {
          throw new ProviderError('bad-response', provider, `${provider}: response was not valid JSON`, res.status)
        }
      }
      last = classifyHttpError(provider, res.status, await res.text(), res.headers)
    } catch (e) {
      if (e instanceof ProviderError) throw e
      // Message only: the error object could carry request details.
      last = new ProviderError('network', provider, `${provider}: network error (${(e as Error).name})`)
    }
    const retryable = last.kind === 'rate-limit' || last.kind === 'server' || last.kind === 'network'
    if (!retryable || attempt === max) throw last
    await sleep(last.retryAfterMs ?? Math.min(1000 * 2 ** (attempt - 1), MAX_BACKOFF_MS))
  }
  throw last as ProviderError
}

export function bytesToBase64(b: Buffer): string {
  return b.toString('base64')
}
