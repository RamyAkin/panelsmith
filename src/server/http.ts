import { ZodError } from 'zod'
import { BudgetError, PriceUnknownError } from '../pipeline/budget'
import { ScriptError } from '../pipeline/script'
import { ProviderError } from '../providers/retry'
import type { ProviderErrorKind } from '../providers/retry'

export interface ApiErrorBody {
  error: { code: string; message: string; detail?: string }
}

export function json(data: unknown, status = 200): Response {
  return Response.json(data, { status })
}

export function fail(status: number, code: string, message: string, detail?: string): Response {
  const body: ApiErrorBody = { error: { code, message, ...(detail ? { detail } : {}) } }
  return Response.json(body, { status })
}

const STATUS: Record<ProviderErrorKind, number> = {
  auth: 401,
  quota: 402,
  'rate-limit': 429,
  'safety-block': 422,
  'model-not-found': 502,
  'bad-request': 502,
  'bad-response': 502,
  server: 502,
  network: 502,
}

function providerMessage(e: ProviderError): string {
  switch (e.kind) {
    case 'auth':
      return e.status === undefined
        ? `No API key for ${e.provider}. Add it to .env.local, restart the server, or pick the fake provider.`
        : `${e.provider} rejected the API key. Check that it is correct and still active.`
    case 'quota':
      return `${e.provider} says the account is out of quota or credit. Add credit, or try another provider.`
    case 'rate-limit':
      return `${e.provider} is rate limiting requests. Wait a minute and try again.`
    case 'safety-block':
      return `${e.provider} blocked this request on safety grounds. Reword the description and try again.`
    case 'model-not-found':
      return `${e.provider} does not offer the configured model. The model name may be out of date.`
    case 'network':
      return `Could not reach ${e.provider}. Check your connection.`
    default:
      return `${e.provider} returned an error. Try again in a moment.`
  }
}

/** Turns anything a route can throw into a JSON error with a friendly message. Never echoes keys or headers. */
export function toErrorResponse(e: unknown): Response {
  if (e instanceof ZodError) {
    return fail(400, 'invalid-input', 'The request was not valid.', e.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '))
  }
  if (e instanceof ProviderError) return fail(STATUS[e.kind], `provider-${e.kind}`, providerMessage(e), e.message)
  if (e instanceof BudgetError) return fail(402, 'budget', e.message)
  if (e instanceof PriceUnknownError) return fail(402, 'price-unknown', e.message)
  if (e instanceof ScriptError) return fail(502, 'script', 'The model did not return a usable script. Try again.', e.message)
  if (e instanceof RouteError) return fail(e.status, e.code, e.message)
  const err = e as NodeJS.ErrnoException
  if (err.code === 'ENOENT') return fail(404, 'not-found', 'Not found.')
  if (/^Invalid (project id|image reference)/.test(err.message ?? '')) return fail(400, 'invalid-id', 'Invalid id.')
  if (/^No (panel|character) /.test(err.message ?? '')) return fail(404, 'not-found', err.message)
  console.error(err)
  return fail(500, 'internal', 'Something went wrong on the server.')
}

export class RouteError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

/** Parses an optional JSON body. An empty body is `{}`. */
export async function readBody(req: Request): Promise<unknown> {
  const text = await req.text()
  if (!text.trim()) return {}
  try {
    return JSON.parse(text)
  } catch {
    throw new RouteError(400, 'invalid-json', 'The request body is not valid JSON.')
  }
}

export async function guard(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn()
  } catch (e) {
    return toErrorResponse(e)
  }
}
