import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { anthropicLLM } from '../src/providers/anthropic'
import { geminiImage } from '../src/providers/gemini-image'
import { geminiLLM } from '../src/providers/gemini'
import { openaiCompatibleLLM } from '../src/providers/openai-compatible'
import { openaiImage } from '../src/providers/openai-image'
import { getImage, getLLM } from '../src/providers/registry'
import { ProviderError, classifyHttpError } from '../src/providers/retry'
import { costUsd } from '../src/providers/ledger'

const fx = (name: string): string => readFileSync(path.join(__dirname, 'fixtures', name), 'utf8')
const json = (body: string, status = 200, headers: Record<string, string> = {}) =>
  new Response(body, { status, headers: { 'content-type': 'application/json', ...headers } })

interface Seen {
  url: string
  init: RequestInit
}
/** A stub fetch that returns the queued responses in order and records each request. */
function stub(...responses: Response[]) {
  const seen: Seen[] = []
  let i = 0
  const f = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    seen.push({ url: String(url), init: init ?? {} })
    return responses[Math.min(i++, responses.length - 1)]!.clone()
  })
  return { fetch: f as unknown as typeof fetch, seen, f }
}
const sleep = vi.fn(async () => {})
const body = (s: Seen) => JSON.parse(s.init.body as string)
const hdr = (s: Seen, k: string) => (s.init.headers as Record<string, string>)[k]
const png = Buffer.from('fake-png-bytes')

describe('anthropic', () => {
  it('sends x-api-key, anthropic-version and the messages body, and parses usage', async () => {
    const s = stub(json(fx('anthropic-ok.json')))
    const llm = anthropicLLM({ apiKey: 'sk-ant-secret', fetch: s.fetch, sleep })
    const r = await llm.generate({ system: 'sys', prompt: 'hi', images: [png], maxTokens: 99 })
    expect(s.seen[0]!.url).toBe('https://api.anthropic.com/v1/messages')
    expect(hdr(s.seen[0]!, 'x-api-key')).toBe('sk-ant-secret')
    expect(hdr(s.seen[0]!, 'anthropic-version')).toBe('2023-06-01')
    const b = body(s.seen[0]!)
    expect(b).toMatchObject({ model: 'claude-sonnet-5-5', max_tokens: 99, system: 'sys' })
    expect(b.messages[0].content[0]).toMatchObject({ type: 'image', source: { type: 'base64', media_type: 'image/png' } })
    expect(b.messages[0].content[1]).toEqual({ type: 'text', text: 'hi' })
    expect(r).toEqual({ text: 'hello world', usage: { inTokens: 120, outTokens: 34, images: 0 } })
  })

  it('honours a custom base URL (OmniRoute)', async () => {
    const s = stub(json(fx('anthropic-ok.json')))
    await anthropicLLM({ apiKey: 'k', baseUrl: 'http://127.0.0.1:20128/', fetch: s.fetch }).generate({ system: '', prompt: 'x', maxTokens: 1 })
    expect(s.seen[0]!.url).toBe('http://127.0.0.1:20128/v1/messages')
  })

  it('maps a refusal to safety-block', async () => {
    const s = stub(json(JSON.stringify({ content: [], stop_reason: 'refusal', usage: {} })))
    await expect(anthropicLLM({ apiKey: 'k', fetch: s.fetch }).generate({ system: '', prompt: 'x', maxTokens: 1 })).rejects.toMatchObject({ kind: 'safety-block' })
  })

  it('has a price for its default model', () => {
    expect(costUsd('claude-sonnet-5-5', { inTokens: 1e6, outTokens: 1e6, images: 0 })).toBe(12)
  })
})

describe('openai-compatible', () => {
  it('posts chat/completions to the configured base URL with a bearer token', async () => {
    const s = stub(json(fx('openai-chat-ok.json')))
    const llm = openaiCompatibleLLM({ apiKey: 'sk-oa', baseUrl: 'http://127.0.0.1:20128/v1', model: 'gemini/flash', fetch: s.fetch })
    const r = await llm.generate({ system: 'sys', prompt: 'hi', images: [png], maxTokens: 10 })
    expect(s.seen[0]!.url).toBe('http://127.0.0.1:20128/v1/chat/completions')
    expect(hdr(s.seen[0]!, 'authorization')).toBe('Bearer sk-oa')
    const b = body(s.seen[0]!)
    expect(b.model).toBe('gemini/flash')
    expect(b.messages[0]).toEqual({ role: 'system', content: 'sys' })
    expect(b.messages[1].content[1].image_url.url).toMatch(/^data:image\/png;base64,/)
    expect(r).toEqual({ text: 'hi there', usage: { inTokens: 50, outTokens: 7, images: 0 } })
  })

  it('defaults to the OpenAI base URL', async () => {
    const s = stub(json(fx('openai-chat-ok.json')))
    await openaiCompatibleLLM({ apiKey: 'k', fetch: s.fetch }).generate({ system: '', prompt: 'x', maxTokens: 1 })
    expect(s.seen[0]!.url).toBe('https://api.openai.com/v1/chat/completions')
  })
})

describe('gemini text', () => {
  it('uses the key header, not the URL, and counts thinking tokens as output', async () => {
    const s = stub(json(fx('gemini-text-ok.json')))
    const r = await geminiLLM({ apiKey: 'AIzaSECRETSECRET', fetch: s.fetch }).generate({ system: 'sys', prompt: 'hi', maxTokens: 50 })
    expect(s.seen[0]!.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent')
    expect(s.seen[0]!.url).not.toContain('AIza')
    expect(hdr(s.seen[0]!, 'x-goog-api-key')).toBe('AIzaSECRETSECRET')
    expect(body(s.seen[0]!).systemInstruction.parts[0].text).toBe('sys')
    expect(r).toEqual({ text: 'gem text', usage: { inTokens: 30, outTokens: 15, images: 0 } })
  })
})

describe('gemini image', () => {
  it('sends refs as inline_data parts, capped at maxRefs, with the aspect ratio', async () => {
    const s = stub(json(fx('gemini-image-ok.json')))
    const img = geminiImage({ apiKey: 'k', fetch: s.fetch })
    expect(img.maxRefs).toBe(3)
    const refs = [1, 2, 3, 4, 5].map((n) => Buffer.from(`ref${n}`))
    const r = await img.generate({ prompt: 'draw', refs, aspect: '3:4' })
    expect(s.seen[0]!.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-image:generateContent')
    const parts = body(s.seen[0]!).contents[0].parts
    expect(parts.filter((p: { inline_data?: unknown }) => p.inline_data)).toHaveLength(3)
    expect(parts[0].inline_data).toEqual({ mime_type: 'image/png', data: Buffer.from('ref1').toString('base64') })
    expect(parts.at(-1)).toEqual({ text: 'draw' })
    expect(body(s.seen[0]!).generationConfig).toEqual({ responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '3:4' } })
    expect(r.png.toString()).toBe('PNGDATA')
    expect(r.usage).toEqual({ inTokens: 800, outTokens: 0, images: 1 })
  })

  it('allows 14 refs on a non-flash image model', () => {
    expect(geminiImage({ apiKey: 'k', model: 'gemini-3-pro-image-preview' }).maxRefs).toBe(14)
  })

  it('classifies a blocked image as safety-block', async () => {
    const s = stub(json(fx('gemini-image-blocked.json')))
    await expect(geminiImage({ apiKey: 'k', fetch: s.fetch }).generate({ prompt: 'x', refs: [], aspect: '1:1' })).rejects.toMatchObject({ kind: 'safety-block' })
  })

  it('edit puts the source image first', async () => {
    const s = stub(json(fx('gemini-image-ok.json')))
    await geminiImage({ apiKey: 'k', fetch: s.fetch }).edit!({ image: Buffer.from('src'), instruction: 'make it blue', refs: [Buffer.from('r')] })
    const parts = body(s.seen[0]!).contents[0].parts
    expect(parts[0].inline_data.data).toBe(Buffer.from('src').toString('base64'))
    expect(parts.at(-1)).toEqual({ text: 'make it blue' })
  })
})

describe('openai image', () => {
  it('uses generations (JSON) without refs', async () => {
    const s = stub(json(fx('openai-image-ok.json')))
    const r = await openaiImage({ apiKey: 'k', fetch: s.fetch }).generate({ prompt: 'p', refs: [], aspect: '16:9' })
    expect(s.seen[0]!.url).toBe('https://api.openai.com/v1/images/generations')
    expect(body(s.seen[0]!)).toMatchObject({ model: 'gpt-image-1', prompt: 'p', size: '1536x1024' })
    expect(r.png.toString()).toBe('PNGDATA')
  })

  it('uses multipart edits with every ref', async () => {
    const s = stub(json(fx('openai-image-ok.json')))
    await openaiImage({ apiKey: 'k', fetch: s.fetch }).generate({ prompt: 'p', refs: [png, png], aspect: '2:3' })
    expect(s.seen[0]!.url).toBe('https://api.openai.com/v1/images/edits')
    const form = s.seen[0]!.init.body as FormData
    expect(form.getAll('image[]')).toHaveLength(2)
    expect(form.get('size')).toBe('1024x1536')
  })
})

describe('errors and retry', () => {
  const cases: [number, string, string][] = [
    [401, '{"error":{"message":"bad key"}}', 'auth'],
    [403, '{}', 'auth'],
    [402, '{}', 'quota'],
    [429, '{"error":{"code":"insufficient_quota","message":"You exceeded your current quota"}}', 'quota'],
    [429, '{"error":{"message":"Rate limit reached"}}', 'rate-limit'],
    [404, '{"error":{"message":"model not found"}}', 'model-not-found'],
    [400, '{"error":{"message":"The model `x` does not exist"}}', 'model-not-found'],
    [400, '{"error":{"message":"blocked by content policy"}}', 'safety-block'],
    [400, '{"error":{"message":"bad field"}}', 'bad-request'],
    [400, '{"error":{"status":"INVALID_ARGUMENT","message":"API key not valid. Please pass a valid API key."}}', 'auth'],
    [400, '{"error":{"message":"Your credit balance is too low to access the API"}}', 'quota'],
    [503, '{}', 'server'],
  ]
  it.each(cases)('HTTP %i classifies as the right kind', (status, text, kind) => {
    expect(classifyHttpError('p', status, text).kind).toBe(kind)
  })

  it('retries a 429 and then succeeds', async () => {
    sleep.mockClear()
    const s = stub(json('{"error":{"message":"slow down"}}', 429, { 'retry-after': '2' }), json(fx('anthropic-ok.json')))
    const r = await anthropicLLM({ apiKey: 'k', fetch: s.fetch, sleep }).generate({ system: '', prompt: 'x', maxTokens: 1 })
    expect(r.text).toBe('hello world')
    expect(s.f).toHaveBeenCalledTimes(2)
    expect(sleep).toHaveBeenCalledWith(2000)
  })

  it('gives up after 3 tries on repeated 429 and 5xx', async () => {
    for (const status of [429, 503]) {
      sleep.mockClear()
      const s = stub(json('{"error":{"message":"nope"}}', status))
      await expect(anthropicLLM({ apiKey: 'k', fetch: s.fetch, sleep }).generate({ system: '', prompt: 'x', maxTokens: 1 })).rejects.toBeInstanceOf(ProviderError)
      expect(s.f).toHaveBeenCalledTimes(3)
      expect(sleep).toHaveBeenCalledTimes(2)
    }
  })

  it('does not retry auth or quota errors', async () => {
    for (const [status, text] of [[401, '{}'], [429, '{"error":{"code":"insufficient_quota"}}']] as const) {
      const s = stub(json(text, status))
      await expect(openaiCompatibleLLM({ apiKey: 'k', fetch: s.fetch, sleep }).generate({ system: '', prompt: 'x', maxTokens: 1 })).rejects.toBeInstanceOf(ProviderError)
      expect(s.f).toHaveBeenCalledTimes(1)
    }
  })

  it('retries a network failure, and never puts the key in the message', async () => {
    const f = vi.fn(async () => {
      throw new TypeError('fetch failed for sk-ant-secret')
    })
    const err = await anthropicLLM({ apiKey: 'sk-ant-secret', fetch: f as unknown as typeof fetch, sleep }).generate({ system: '', prompt: 'x', maxTokens: 1 }).then(() => undefined, (e: ProviderError) => e)
    expect(f).toHaveBeenCalledTimes(3)
    expect(err?.kind).toBe('network')
    expect(err?.message).not.toContain('sk-ant')
  })

  it('redacts key-like strings echoed by the API', () => {
    const e = classifyHttpError('openai', 401, '{"error":{"message":"Incorrect API key provided: sk-proj-abcd1234***"}}')
    expect(e.message).not.toContain('sk-proj')
    expect(e.kind).toBe('auth')
  })
})

describe('registry wiring', () => {
  it('builds the real providers from env keys', () => {
    expect(getLLM({ ANTHROPIC_API_KEY: 'k' }).id).toBe('anthropic')
    expect(getLLM({ GEMINI_API_KEY: 'k' }).id).toBe('gemini')
    expect(getLLM({ OPENAI_API_KEY: 'k', OPENAI_BASE_URL: 'http://127.0.0.1:20128/v1' }).id).toBe('openai-compatible')
    expect(getImage({ GEMINI_API_KEY: 'k' }).id).toBe('gemini-image')
    expect(getImage({ OPENAI_API_KEY: 'k' }).id).toBe('openai-image')
  })
})
