import { DEFAULT_BASE_URLS, DEFAULT_MODELS } from '../config'
import { ProviderError, bytesToBase64, requestJson } from './retry'
import type { HttpOptions } from './retry'
import type { LLMProvider } from './types'

export interface AnthropicOptions extends HttpOptions {
  apiKey: string
  /** No trailing /v1. Point this at OmniRoute (http://127.0.0.1:20128) to route through it. */
  baseUrl?: string
  model?: string
}

interface MessagesResponse {
  content?: { type: string; text?: string }[]
  stop_reason?: string
  usage?: { input_tokens?: number; output_tokens?: number }
}

export function anthropicLLM(o: AnthropicOptions): LLMProvider {
  const model = o.model ?? DEFAULT_MODELS.anthropic
  const base = (o.baseUrl ?? DEFAULT_BASE_URLS.anthropic).replace(/\/+$/, '')
  return {
    id: 'anthropic',
    model,
    async generate(req) {
      const content: unknown[] = (req.images ?? []).map((img) => ({
        type: 'image',
        source: { type: 'base64', media_type: 'image/png', data: bytesToBase64(img) },
      }))
      content.push({ type: 'text', text: req.prompt })
      const json = (await requestJson(
        'anthropic',
        `${base}/v1/messages`,
        {
          method: 'POST',
          headers: { 'x-api-key': o.apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
          body: JSON.stringify({ model, max_tokens: req.maxTokens, system: req.system, messages: [{ role: 'user', content }] }),
        },
        o,
      )) as MessagesResponse
      if (json.stop_reason === 'refusal') {
        throw new ProviderError('safety-block', 'anthropic', 'anthropic: the model declined this request')
      }
      const text = (json.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('')
      return {
        text,
        usage: { inTokens: json.usage?.input_tokens ?? 0, outTokens: json.usage?.output_tokens ?? 0, images: 0 },
      }
    },
  }
}
