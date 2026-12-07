import { DEFAULT_MODELS } from '../config'
import { assertNotBlocked, geminiCall, geminiUsage, inlineImage } from './gemini'
import type { GeminiOptions, GeminiResponse } from './gemini'
import { ProviderError } from './retry'
import type { ImageProvider } from './types'
import type { Aspect } from '../core/types'

export interface GeminiImageOptions extends GeminiOptions {
  maxRefs?: number
}

function extractPng(json: GeminiResponse): Buffer {
  assertNotBlocked(json)
  for (const p of json.candidates?.[0]?.content?.parts ?? []) {
    const data = p.inlineData?.data ?? p.inline_data?.data
    if (data) return Buffer.from(data, 'base64')
  }
  throw new ProviderError('bad-response', 'gemini', 'gemini: the response held no image (the model may have answered in text only)')
}

/** Gemini "Nano Banana" image generation and editing, with reference images as inline_data parts. */
export function geminiImage(o: GeminiImageOptions): ImageProvider {
  const model = o.model ?? DEFAULT_MODELS.geminiImage
  // 2.5 Flash Image works best with up to 3 inputs; the Pro and Gemini 3 image models take up to 14.
  const maxRefs = o.maxRefs ?? (/flash-image/.test(model) ? 3 : 14)

  async function draw(parts: unknown[], aspect?: Aspect) {
    const json = await geminiCall(o, model, {
      contents: [{ role: 'user', parts }],
      generationConfig: { responseModalities: ['IMAGE'], ...(aspect ? { imageConfig: { aspectRatio: aspect } } : {}) },
    })
    const png = extractPng(json)
    return { png, usage: { inTokens: geminiUsage(json).inTokens, outTokens: 0, images: 1 } }
  }

  return {
    id: 'gemini-image',
    model,
    maxRefs,
    generate: (req) => draw([...req.refs.slice(0, maxRefs).map(inlineImage), { text: req.prompt }], req.aspect),
    edit: (req) => draw([inlineImage(req.image), ...req.refs.slice(0, maxRefs - 1).map(inlineImage), { text: req.instruction }]),
  }
}
