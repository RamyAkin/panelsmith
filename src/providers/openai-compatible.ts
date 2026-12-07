import { DEFAULT_BASE_URLS, DEFAULT_MODELS } from '../config'
import { ProviderError, bytesToBase64, requestJson } from './retry'
import type { HttpOptions } from './retry'
import type { LLMProvider } from './types'

export interface OpenAICompatibleOptions extends HttpOptions {
  apiKey: string
  /** Includes /v1 where the server needs it, e.g. https://openrouter.ai/api/v1 or http://127.0.0.1:20128/v1. */
  baseUrl?: string
  model?: string
}

interface ChatResponse {
  choices?: { message?: { content?: string | null }; finish_reason?: string }[]
  usage?: { prompt_tokens?: number; completion_tokens?: number }
}

export function openaiCompatibleLLM(o: OpenAICompatibleOptions): LLMProvider {
  const model = o.model ?? DEFAULT_MODELS.openai
  const base = (o.baseUrl ?? DEFAULT_BASE_URLS.openai).replace(/\/+$/, '')
  return {
    id: 'openai-compatible',
    model,
    async generate(req) {
      const parts: unknown[] = [{ type: 'text', text: req.prompt }]
      for (const img of req.images ?? []) {
        parts.push({ type: 'image_url', image_url: { url: `data:image/png;base64,${bytesToBase64(img)}` } })
      }
      const json = (await requestJson(
        'openai-compatible',
        `${base}/chat/completions`,
        {
          method: 'POST',
          headers: { authorization: `Bearer ${o.apiKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            model,
            max_tokens: req.maxTokens,
            messages: [
              { role: 'system', content: req.system },
              { role: 'user', content: parts },
            ],
          }),
        },
        o,
      )) as ChatResponse
      const choice = json.choices?.[0]
      if (choice?.finish_reason === 'content_filter') {
        throw new ProviderError('safety-block', 'openai-compatible', 'openai-compatible: output blocked by the content filter')
      }
      return {
        text: choice?.message?.content ?? '',
        usage: { inTokens: json.usage?.prompt_tokens ?? 0, outTokens: json.usage?.completion_tokens ?? 0, images: 0 },
      }
    },
  }
}
