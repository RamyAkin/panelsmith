import { describe, expect, it } from 'vitest'
import { chooseProviders } from '../src/config'
import { costUsd } from '../src/providers/ledger'
import { ollamaLLM } from '../src/providers/ollama'
import { ProviderError } from '../src/providers/retry'
import { resolveLLM } from '../src/server/providers'

function fakeFetch(status: number, body: unknown) {
  const calls: { url: string; body: Record<string, any> }[] = []
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) })
    return new Response(JSON.stringify(body), { status })
  }) as unknown as typeof fetch
  return { calls, f }
}

describe('ollama text provider', () => {
  it('asks for JSON, unloads the model after the reply, and maps token counts', async () => {
    const { calls, f } = fakeFetch(200, { message: { content: '{"a":1}' }, prompt_eval_count: 12, eval_count: 34 })
    const llm = ollamaLLM({ model: 'qwen3:8b', fetch: f })
    const out = await llm.generate({ system: 'sys', prompt: 'hi', maxTokens: 500, images: [Buffer.from('png')] })
    expect(out).toEqual({ text: '{"a":1}', usage: { inTokens: 12, outTokens: 34, images: 0 } })
    const c = calls[0]!
    expect(c.url).toBe('http://127.0.0.1:11434/api/chat')
    // The call carries an image, so the vision model answers it.
    expect(c.body).toMatchObject({ model: 'qwen3-vl:8b', stream: false, think: false, keep_alive: 0, format: 'json' })
    expect(c.body.options.num_predict).toBe(500)
    expect(c.body.messages[1]).toEqual({ role: 'user', content: 'hi', images: [Buffer.from('png').toString('base64')] })
    expect(llm.model).toBe('ollama/qwen3:8b')
  })

  it('sends calls with images to the vision model, which sets the box order', async () => {
    const { calls, f } = fakeFetch(200, { message: { content: '{}' } })
    const llm = ollamaLLM({ model: 'text-only:9b', visionModel: 'qwen3.5:2b', fetch: f })
    await llm.generate({ system: '', prompt: 'write', maxTokens: 10 })
    await llm.generate({ system: '', prompt: 'look', maxTokens: 10, images: [Buffer.from('png')] })
    expect(calls.map((c) => c.body.model)).toEqual(['text-only:9b', 'qwen3.5:2b'])
    expect(llm.boxOrder).toBe('xy')
    expect(ollamaLLM({ visionModel: 'llava:7b' }).boxOrder).toBe('yx')
  })

  it('says how to get a missing model, and when Ollama is not running', async () => {
    const missing = ollamaLLM({ model: 'nope', fetch: fakeFetch(404, { error: 'model "nope" not found' }).f })
    await expect(missing.generate({ system: '', prompt: '', maxTokens: 1 })).rejects.toThrow('ollama pull nope')
    const down = ollamaLLM({ fetch: (async () => Promise.reject(new TypeError('fetch failed'))) as unknown as typeof fetch })
    const err = await down.generate({ system: '', prompt: '', maxTokens: 1 }).catch((e) => e)
    expect(err).toBeInstanceOf(ProviderError)
    expect(err.message).toContain('Is the Ollama app running?')
  })

  it('costs nothing, needs no key, and is the text default when OLLAMA_MODEL is set', () => {
    expect(costUsd('ollama/anything:7b', { inTokens: 1000, outTokens: 1000, images: 0 })).toBe(0)
    expect(costUsd('unlisted-model', { inTokens: 1, outTokens: 0, images: 0 })).toBeNull()
    expect(resolveLLM({ llm: 'ollama' }, { topic: 't' }, { OLLAMA_MODEL: 'qwen3:8b' }).model).toBe('ollama/qwen3:8b')
    expect(chooseProviders({ OLLAMA_MODEL: 'qwen3:8b', GEMINI_API_KEY: 'x' }).llm).toBe('ollama')
    expect(chooseProviders({ GEMINI_API_KEY: 'x' }).llm).toBe('gemini')
  })
})
