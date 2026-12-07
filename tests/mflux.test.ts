import { writeFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { mfluxImage, mfluxSize, type Runner } from '../src/providers/mflux'
import { resolveImage } from '../src/server/providers'

const PNG = Buffer.from('89504e470d0a1a0a', 'hex')

function recorder(fail?: unknown) {
  const calls: { bin: string; args: string[]; env: NodeJS.ProcessEnv }[] = []
  const run: Runner = async (bin, args, env) => {
    calls.push({ bin, args, env })
    if (fail) throw fail
    await writeFile(args[args.indexOf('--output') + 1]!, PNG)
    return ''
  }
  return { calls, run }
}

describe('mflux image provider', () => {
  it('renders text-to-image offline with the saved weights', async () => {
    const r = recorder()
    const p = mfluxImage({ modelPath: '/m/klein', run: r.run })
    const out = await p.generate({ prompt: 'a cat', refs: [], aspect: '2:3' })
    expect(out.png.equals(PNG)).toBe(true)
    expect(out.usage).toEqual({ inTokens: 0, outTokens: 0, images: 1 })
    const c = r.calls[0]!
    expect(c.bin).toBe('mflux-generate-flux2')
    expect(c.env.HF_HUB_OFFLINE).toBe('1')
    expect(c.args).toEqual(expect.arrayContaining(['--model', '/m/klein', '--base-model', 'flux2-klein-4b', '--prompt', 'a cat']))
    expect(c.args).not.toContain('--image-paths')
  })

  it('defaults to one reference and 0.6 MP, and caps references at two', async () => {
    const one = recorder()
    await mfluxImage({ run: one.run }).generate({ prompt: 'x', refs: [PNG, PNG], aspect: '1:1' })
    const a = one.calls[0]!.args
    expect(a.slice(a.indexOf('--image-paths') + 1)).toHaveLength(1)
    expect(a[a.indexOf('--width') + 1]).toBe(String(mfluxSize('1:1', 0.6).w))

    const r = recorder()
    const p = mfluxImage({ run: r.run, maxRefs: 5 })
    await p.generate({ prompt: 'x', refs: [PNG, PNG, PNG], aspect: '1:1' })
    const c = r.calls[0]!
    expect(c.bin).toBe('mflux-generate-flux2-edit')
    const i = c.args.indexOf('--image-paths')
    expect(c.args.slice(i + 1)).toHaveLength(2)
  })

  it('reports missing weights as model-not-found', async () => {
    const err = Object.assign(new Error('exit 1'), { output: 'FileNotFoundError: No safetensors files found in /m/transformer' })
    const p = mfluxImage({ run: recorder(err).run })
    await expect(p.generate({ prompt: 'x', refs: [], aspect: '1:1' })).rejects.toMatchObject({ kind: 'model-not-found' })
  })

  it('reports a missing binary plainly', async () => {
    const err = Object.assign(new Error('spawn'), { code: 'ENOENT' })
    const p = mfluxImage({ run: recorder(err).run })
    await expect(p.generate({ prompt: 'x', refs: [], aspect: '1:1' })).rejects.toMatchObject({ kind: 'auth', message: /not installed/ })
  })

  it('sizes about one megapixel in multiples of 64', () => {
    for (const a of ['1:1', '2:3', '3:2', '3:4', '4:3', '9:16', '16:9'] as const) {
      const { w, h } = mfluxSize(a)
      expect(w % 64).toBe(0)
      expect(h % 64).toBe(0)
      expect(w * h).toBeGreaterThan(0.85e6)
      expect(w * h).toBeLessThan(1.2e6)
    }
    expect(mfluxSize('1:1')).toEqual({ w: 1024, h: 1024 })
  })

  it('renders smaller and with one reference when asked', async () => {
    const r = recorder()
    const p = mfluxImage({ run: r.run, megapixels: 0.6, maxRefs: 1 })
    expect(p.maxRefs).toBe(1)
    await p.generate({ prompt: 'x', refs: [PNG, PNG], aspect: '1:1' })
    const a = r.calls[0]!.args
    expect(a.slice(a.indexOf('--image-paths') + 1, a.indexOf('--image-paths') + 3).filter((v) => v.endsWith('.png'))).toHaveLength(1)
    const w = Number(a[a.indexOf('--width') + 1])
    expect(w).toBe(768)
  })

  it('never runs two renders at once, and passes the memory flags', async () => {
    let live = 0
    let peak = 0
    const flags: string[][] = []
    const run: Runner = async (_bin, args) => {
      flags.push(args)
      live++
      peak = Math.max(peak, live)
      await new Promise((r) => setTimeout(r, 20))
      await writeFile(args[args.indexOf('--output') + 1]!, PNG)
      live--
      return ''
    }
    const p = mfluxImage({ run })
    const failing = mfluxImage({ run: recorder(Object.assign(new Error('x'), { output: 'boom' })).run })
    await Promise.allSettled([
      p.generate({ prompt: 'a', refs: [], aspect: '1:1' }),
      failing.generate({ prompt: 'b', refs: [], aspect: '1:1' }),
      p.generate({ prompt: 'c', refs: [], aspect: '1:1' }),
    ])
    expect(peak).toBe(1)
    expect(flags).toHaveLength(2)
    for (const a of flags) expect(a).toEqual(expect.arrayContaining(['--low-ram', '--mlx-cache-limit-gb', '2.5']))
  })

  it('is picked without any key', () => {
    expect(resolveImage({ image: 'mflux' }, {}).id).toBe('mflux')
  })
})

describe('mflux price', () => {
  it('is free under the budget estimate for a panel, tokens included', async () => {
    const { costUsd } = await import('../src/providers/ledger')
    const { ESTIMATE } = await import('../src/pipeline/budget')
    expect(costUsd('flux2-klein-4b', ESTIMATE.image)).toBe(0)
  })
})
