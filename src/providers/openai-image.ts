import { DEFAULT_BASE_URLS, DEFAULT_MODELS } from '../config'
import type { Aspect } from '../core/types'
import { ProviderError, requestJson } from './retry'
import type { HttpOptions } from './retry'
import type { ImageProvider } from './types'

export interface OpenAIImageOptions extends HttpOptions {
  /** Empty for a local server that takes no key: no authorization header is sent. */
  apiKey: string
  baseUrl?: string
  model?: string
}

interface ImagesResponse {
  data?: { b64_json?: string }[]
}

function sizeFor(aspect: Aspect): string {
  const [w, h] = aspect.split(':').map(Number) as [number, number]
  return w === h ? '1024x1024' : w > h ? '1536x1024' : '1024x1536'
}

function toPng(json: ImagesResponse): Buffer {
  const b64 = json.data?.[0]?.b64_json
  if (!b64) throw new ProviderError('bad-response', 'openai-image', 'openai-image: the response held no image')
  return Buffer.from(b64, 'base64')
}

/**
 * gpt-image, or any server with the same /images API (OPENAI_IMAGE_BASE_URL): JSON generations
 * without references, multipart edits with them.
 */
export function openaiImage(o: OpenAIImageOptions): ImageProvider {
  const model = o.model ?? DEFAULT_MODELS.openaiImage
  const base = (o.baseUrl ?? DEFAULT_BASE_URLS.openai).replace(/\/+$/, '')
  const auth: Record<string, string> = o.apiKey ? { authorization: `Bearer ${o.apiKey}` } : {}
  const usage = { inTokens: 0, outTokens: 0, images: 1 }

  async function edits(prompt: string, images: Buffer[], size?: string) {
    const form = new FormData()
    form.set('model', model)
    form.set('prompt', prompt)
    if (size) form.set('size', size)
    images.forEach((img, i) => form.append('image[]', new Blob([new Uint8Array(img)], { type: 'image/png' }), `ref-${i}.png`))
    const json = (await requestJson('openai-image', `${base}/images/edits`, { method: 'POST', headers: auth, body: form }, o)) as ImagesResponse
    return { png: toPng(json), usage }
  }

  return {
    id: 'openai-image',
    model,
    maxRefs: 16,
    async generate(req) {
      const refs = req.refs.slice(0, 16)
      if (refs.length > 0) return edits(req.prompt, refs, sizeFor(req.aspect))
      const json = (await requestJson(
        'openai-image',
        `${base}/images/generations`,
        {
          method: 'POST',
          headers: { ...auth, 'content-type': 'application/json' },
          body: JSON.stringify({ model, prompt: req.prompt, size: sizeFor(req.aspect), n: 1 }),
        },
        o,
      )) as ImagesResponse
      return { png: toPng(json), usage }
    },
    edit: (req) => edits(req.instruction, [req.image, ...req.refs.slice(0, 15)]),
  }
}
