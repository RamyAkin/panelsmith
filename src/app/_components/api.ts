import type { Project } from '../../core/types'

export interface ProjectView {
  project: Project
  cost: { usd: number; unknown: number }
}

export interface Picks {
  llm?: string
  image?: string
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly detail?: string,
    /** The server's error code, such as 'already-drawing'. */
    public readonly code?: string,
  ) {
    super(message)
  }
}

/** Calls an API route and returns its JSON. Failures throw an ApiError with the friendly message. */
export async function api<T>(url: string, init?: { method?: string; body?: unknown }): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, {
      method: init?.method ?? (init?.body === undefined ? 'GET' : 'POST'),
      headers: init?.body === undefined ? undefined : { 'content-type': 'application/json' },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    })
  } catch {
    throw new ApiError('Could not reach the Panelsmith server. Is it still running?')
  }
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string; detail?: string } } | null)?.error
    throw new ApiError(err?.message ?? `Request failed (HTTP ${res.status}).`, err?.detail, err?.code)
  }
  return data as T
}

export const usd = (n: number) => `$${n.toFixed(n < 0.1 ? 3 : 2)}`

/** Downloads a file from a GET route. Failures throw an ApiError, as api() does. */
export async function download(url: string, filename: string): Promise<void> {
  let res: Response
  try {
    res = await fetch(url)
  } catch {
    throw new ApiError('Could not reach the Panelsmith server. Is it still running?')
  }
  if (!res.ok) {
    const err = ((await res.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null)?.error
    throw new ApiError(err?.message ?? `Request failed (HTTP ${res.status}).`, undefined, err?.code)
  }
  const href = URL.createObjectURL(await res.blob())
  const a = document.createElement('a')
  a.href = href
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(href), 10_000)
}
