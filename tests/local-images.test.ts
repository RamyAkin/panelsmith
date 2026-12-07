import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { describe, expect, it } from 'vitest'
import { chooseProviders } from '../src/config'
import { resolveImage } from '../src/server/providers'

const PNG_B64 = Buffer.from('89504e470d0a1a0a', 'hex').toString('base64')

describe('images from a local OpenAI-compatible server', () => {
  it('works with no key, sends the configured model, and is the default once its URL is set', async () => {
    const seen: { url?: string; auth?: string; body?: Record<string, unknown> } = {}
    const server = createServer((req, res) => {
      let raw = ''
      req.on('data', (c) => (raw += c))
      req.on('end', () => {
        Object.assign(seen, { url: req.url, auth: req.headers.authorization, body: JSON.parse(raw) })
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify({ data: [{ b64_json: PNG_B64 }] }))
      })
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const env = { OPENAI_IMAGE_BASE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, OPENAI_IMAGE_MODEL: 'sd-turbo' }
    try {
      expect(chooseProviders(env).image).toBe('openai-image')
      const image = resolveImage({}, env)
      expect(image.model).toBe('sd-turbo')
      const out = await image.generate({ prompt: 'a cat', refs: [], aspect: '2:3' })
      expect(out.png.toString('base64')).toBe(PNG_B64)
      expect(seen).toMatchObject({ url: '/v1/images/generations', auth: undefined, body: { model: 'sd-turbo', prompt: 'a cat' } })
    } finally {
      server.close()
    }
  })

  it('still needs a key for api.openai.com', () => {
    expect(() => resolveImage({ image: 'openai-image' }, {})).toThrow('OPENAI_API_KEY is not set')
  })
})
