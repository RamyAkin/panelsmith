import { ProviderError, bytesToBase64 } from './retry'
import type { LLMProvider } from './types'

/** Text: script and outline. */
export const OLLAMA_DEFAULT_MODEL = 'qwen3:8b'
/**
 * Vision: the panel check. On test panels the 2B misplaced or dropped heads and its duplicate
 * counts changed from run to run; the 8B boxed every head. About 6 GB, unloaded after each call.
 */
export const OLLAMA_DEFAULT_VISION_MODEL = 'qwen3-vl:8b'
export const OLLAMA_DEFAULT_URL = 'http://127.0.0.1:11434'
/** Ledger and price-table prefix: every model behind it runs on this machine and costs nothing per call. */
export const OLLAMA_PREFIX = 'ollama/'

export interface OllamaOptions {
  model?: string
  /** Answers calls that carry images. Most text models cannot see. */
  visionModel?: string
  baseUrl?: string
  fetch?: typeof fetch
  /** Context window in tokens. A 20-page outline plus a page prompt and its reply fit in 8k; more costs memory. */
  numCtx?: number
  timeoutMs?: number
}

interface ChatResponse {
  message?: { content?: string }
  prompt_eval_count?: number
  eval_count?: number
  error?: string
}

/**
 * A text model served by Ollama on this machine, through its native /api/chat.
 * `keep_alive: 0` unloads the model after every reply. A 12B model holds about 7 GB, and mflux
 * needs about 8 GB, so on a 16 to 18 GB Mac the two must never sit in memory together.
 * Every caller here wants one JSON object back, so JSON mode is always on.
 */
export function ollamaLLM(o: OllamaOptions = {}): LLMProvider {
  const name = o.model ?? OLLAMA_DEFAULT_MODEL
  const vision = o.visionModel ?? OLLAMA_DEFAULT_VISION_MODEL
  const base = (o.baseUrl ?? OLLAMA_DEFAULT_URL).replace(/\/+$/, '')
  return {
    id: 'ollama',
    model: OLLAMA_PREFIX + name,
    boxOrder: /qwen/i.test(vision) ? 'xy' : 'yx',
    async generate(req) {
      const doFetch = o.fetch ?? fetch
      const model = req.images?.length ? vision : name
      let res: Response
      try {
        res = await doFetch(`${base}/api/chat`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          signal: AbortSignal.timeout(o.timeoutMs ?? 10 * 60_000),
          body: JSON.stringify({
            model,
            stream: false,
            think: false,
            keep_alive: 0,
            format: 'json',
            options: { num_ctx: o.numCtx ?? 8192, num_predict: req.maxTokens },
            messages: [
              { role: 'system', content: req.system },
              { role: 'user', content: req.prompt, ...(req.images?.length ? { images: req.images.map(bytesToBase64) } : {}) },
            ],
          }),
        })
      } catch (e) {
        const timedOut = (e as Error).name === 'TimeoutError'
        throw new ProviderError(
          'network',
          'ollama',
          timedOut ? `ollama: ${model} did not answer in time` : `ollama: not reachable at ${base}. Is the Ollama app running?`,
        )
      }
      const json = (await res.json().catch(() => ({}))) as ChatResponse
      if (!res.ok) {
        const msg = (json.error ?? `HTTP ${res.status}`).slice(0, 300)
        if (res.status === 404) throw new ProviderError('model-not-found', 'ollama', `ollama: ${msg} (run: ollama pull ${model})`, 404)
        throw new ProviderError(res.status >= 500 ? 'server' : 'bad-request', 'ollama', `ollama: ${msg}`, res.status)
      }
      return {
        text: json.message?.content ?? '',
        usage: { inTokens: json.prompt_eval_count ?? 0, outTokens: json.eval_count ?? 0, images: 0 },
      }
    },
  }
}
