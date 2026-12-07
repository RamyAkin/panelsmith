import { Resvg } from '@resvg/resvg-js'
import type { Aspect } from '../core/types'
import type { ImageEditRequest, ImageProvider, ImageRequest, LLMProvider, LLMRequest, Usage } from './types'

export type FakeCall =
  | { kind: 'llm'; req: LLMRequest }
  | { kind: 'image'; req: ImageRequest }
  | { kind: 'edit'; req: ImageEditRequest }

/** Shared, ordered log of calls. Tests read it to check call order and refs. */
export type FakeCallLog = FakeCall[]

const SIZES: Record<Aspect, [number, number]> = {
  '1:1': [512, 512],
  '2:3': [512, 768],
  '3:2': [768, 512],
  '3:4': [576, 768],
  '4:3': [768, 576],
  '9:16': [432, 768],
  '16:9': [768, 432],
}

export function fakeLLM(opts: {
  /** Reply text. Default: "ok". A function gets the request and call index. */
  respond?: string | string[] | ((req: LLMRequest, n: number) => string)
  log?: FakeCallLog
} = {}): LLMProvider {
  let n = 0
  return {
    id: 'fake',
    model: 'fake-llm',
    async generate(req) {
      opts.log?.push({ kind: 'llm', req })
      const r = opts.respond ?? 'ok'
      const text = typeof r === 'function' ? r(req, n) : Array.isArray(r) ? (r[Math.min(n, r.length - 1)] ?? 'ok') : r
      n++
      const usage: Usage = {
        inTokens: Math.ceil((req.system.length + req.prompt.length) / 4),
        outTokens: Math.ceil(text.length / 4),
        images: 0,
      }
      return { text, usage }
    },
  }
}

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** A flat labelled rectangle as SVG. Resvg has no system fonts here, so the label is a bar, not glyphs. */
function labelledSvg(w: number, h: number, hue: number, label: string): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
    `<title>${escapeXml(label)}</title>` +
    `<rect width="${w}" height="${h}" fill="hsl(${hue},45%,80%)"/>` +
    `<rect x="${w * 0.1}" y="${h * 0.45}" width="${w * 0.8}" height="${h * 0.1}" fill="hsl(${hue},45%,35%)"/>` +
    `</svg>`
  )
}

export function fakeImage(opts: { maxRefs?: number; log?: FakeCallLog } = {}): ImageProvider {
  let n = 0
  const render = (w: number, h: number, label: string): Buffer => {
    const png = new Resvg(labelledSvg(w, h, (n * 47) % 360, label)).render().asPng()
    n++
    return Buffer.from(png)
  }
  const usage: Usage = { inTokens: 0, outTokens: 0, images: 1 }
  return {
    id: 'fake',
    model: 'fake-image',
    maxRefs: opts.maxRefs ?? 14,
    async generate(req) {
      opts.log?.push({ kind: 'image', req })
      const [w, h] = SIZES[req.aspect]
      return { png: render(w, h, req.prompt.slice(0, 80)), usage }
    },
    async edit(req) {
      opts.log?.push({ kind: 'edit', req })
      return { png: render(512, 512, req.instruction.slice(0, 80)), usage }
    },
  }
}
