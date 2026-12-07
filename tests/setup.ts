import { beforeEach } from 'vitest'

const realFetch = globalThis.fetch
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]', '::1'])

// No test may use real keys or provider choices from the developer's shell.
for (const k of ['ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_BASE_URL', 'OPENAI_BASE_URL', 'OPENAI_IMAGE_BASE_URL', 'OPENAI_IMAGE_MODEL', 'OLLAMA_MODEL', 'OLLAMA_VISION_MODEL', 'OLLAMA_HOST', 'MFLUX_MODEL']) {
  delete process.env[k]
}

export const NETWORK_BLOCKED = 'Network blocked in tests'

globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  const host = new URL(raw).hostname
  if (!LOOPBACK.has(host)) {
    return Promise.reject(new Error(`${NETWORK_BLOCKED}: ${host}`))
  }
  return realFetch(input, init)
}) as typeof fetch

beforeEach(() => {
  process.env.PROVIDERS = 'fake'
})
