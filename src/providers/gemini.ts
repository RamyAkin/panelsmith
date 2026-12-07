import { DEFAULT_BASE_URLS, DEFAULT_MODELS } from '../config'
import { ProviderError, bytesToBase64, requestJson } from './retry'
import type { HttpOptions } from './retry'
import type { LLMProvider, Usage } from './types'

export interface GeminiOptions extends HttpOptions {
  apiKey: string
  baseUrl?: string
  model?: string
}

export interface GeminiResponse {
  candidates?: {
    finishReason?: string
    content?: { parts?: { text?: string; inlineData?: { data?: string }; inline_data?: { data?: string } }[] }
  }[]
  promptFeedback?: { blockReason?: string }
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number }
}

const BLOCKED_FINISH = new Set(['SAFETY', 'PROHIBITED_CONTENT', 'IMAGE_SAFETY', 'BLOCKLIST', 'SPII', 'RECITATION'])

/** Shared by the Gemini text and image providers. The key goes in a header, never the URL. */
export function geminiCall(o: GeminiOptions, model: string, body: unknown): Promise<GeminiResponse> {
  const base = (o.baseUrl ?? DEFAULT_BASE_URLS.gemini).replace(/\/+$/, '')
  return requestJson(
    'gemini',
    `${base}/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: 'POST',
      headers: { 'x-goog-api-key': o.apiKey, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    },
    o,
  ) as Promise<GeminiResponse>
}

/** Throws safety-block if Gemini blocked the prompt or the output. */
export function assertNotBlocked(json: GeminiResponse): void {
  const reason = json.promptFeedback?.blockReason ?? json.candidates?.find((c) => c.finishReason && BLOCKED_FINISH.has(c.finishReason))?.finishReason
  if (reason) throw new ProviderError('safety-block', 'gemini', `gemini: blocked by safety filters (${reason})`)
}

export function inlineImage(png: Buffer): { inline_data: { mime_type: string; data: string } } {
  return { inline_data: { mime_type: 'image/png', data: bytesToBase64(png) } }
}

export function geminiUsage(json: GeminiResponse): Pick<Usage, 'inTokens' | 'outTokens'> {
  const u = json.usageMetadata
  return { inTokens: u?.promptTokenCount ?? 0, outTokens: (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0) }
}

export function geminiLLM(o: GeminiOptions): LLMProvider {
  const model = o.model ?? DEFAULT_MODELS.gemini
  return {
    id: 'gemini',
    model,
    async generate(req) {
      const parts: unknown[] = (req.images ?? []).map(inlineImage)
      parts.push({ text: req.prompt })
      const json = await geminiCall(o, model, {
        systemInstruction: { parts: [{ text: req.system }] },
        contents: [{ role: 'user', parts }],
        generationConfig: { maxOutputTokens: req.maxTokens },
      })
      assertNotBlocked(json)
      const text = (json.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('')
      return { text, usage: { ...geminiUsage(json), images: 0 } }
    },
  }
}
