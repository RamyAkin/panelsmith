import { describe, expect, it } from 'vitest'
import { NETWORK_BLOCKED } from './setup'

describe('network guard', () => {
  it('throws on a non-loopback host', async () => {
    await expect(fetch('https://example.com')).rejects.toThrow(NETWORK_BLOCKED)
  })

  it('does not block loopback (fails with a connection error instead)', async () => {
    const err = await fetch('http://127.0.0.1:1/').catch((e: Error) => e)
    expect(err).toBeInstanceOf(Error)
    expect((err as Error).message).not.toContain(NETWORK_BLOCKED)
  })

  it('has no provider keys in the environment', () => {
    for (const k of ['ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'OPENAI_API_KEY']) {
      expect(process.env[k]).toBeUndefined()
    }
  })
})
