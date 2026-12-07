import { describe, expect, it } from 'vitest'
import { checkLocalRequest } from '../src/server/origin'

const make = (headers: Record<string, string>, method = 'POST') =>
  new Request('http://127.0.0.1:3917/api/projects', { method, headers, body: method === 'GET' ? undefined : '{}' })
const json = { 'content-type': 'application/json' }
const ok = { host: '127.0.0.1:3917' }

describe('local request guard', () => {
  it('rejects a foreign Host, even for GET', async () => {
    const res = checkLocalRequest(make({ host: 'evil.example:3917' }, 'GET'), '3917')
    expect(res?.status).toBe(403)
    expect(((await res!.json()) as any).error.code).toBe('bad-host')
  })

  it('accepts loopback hosts and rejects another port', () => {
    for (const host of ['127.0.0.1:3917', 'localhost:3917', '[::1]:3917']) {
      expect(checkLocalRequest(make({ host }, 'GET'), '3917')).toBeNull()
    }
    expect(checkLocalRequest(make({ host: '127.0.0.1:9999' }, 'GET'), '3917')?.status).toBe(403)
  })

  it('rejects a write from a foreign Origin', () => {
    const res = checkLocalRequest(make({ ...ok, ...json, origin: 'http://evil.example:3917' }), '3917')
    expect(res?.status).toBe(403)
  })

  it('rejects a write with Sec-Fetch-Site cross-site when Origin is absent', () => {
    expect(checkLocalRequest(make({ ...ok, ...json, 'sec-fetch-site': 'cross-site' }), '3917')?.status).toBe(403)
  })

  it('rejects text/plain writes', () => {
    const res = checkLocalRequest(make({ ...ok, 'content-type': 'text/plain', origin: 'http://127.0.0.1:3917' }), '3917')
    expect(res?.status).toBe(403)
  })

  it('lets a same-origin JSON write through', () => {
    expect(checkLocalRequest(make({ ...ok, ...json, origin: 'http://127.0.0.1:3917' }), '3917')).toBeNull()
    expect(checkLocalRequest(make({ ...ok, ...json }), '3917')).toBeNull()
  })
})
