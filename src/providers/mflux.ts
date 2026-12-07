import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { Aspect } from '../core/types'
import { ProviderError } from './retry'
import { cropToFirstFigure } from './sheet-crop'
import type { ImageProvider } from './types'

/** Runs a binary and resolves with its combined output, or rejects with the error and that output. */
export type Runner = (bin: string, args: string[], env: NodeJS.ProcessEnv) => Promise<string>

export interface MfluxOptions {
  /** Folder written by `mflux-save` (transformer, text_encoder, vae, tokenizer). */
  modelPath?: string
  baseModel?: string
  steps?: number
  bin?: string
  editBin?: string
  run?: Runner
  /** Output size in megapixels. Activations grow with it; 0.6 suits a 16 to 18 GB Mac. */
  megapixels?: number
  /** Reference images per render, 1 or 2. Each one adds to the edit tool's memory. */
  maxRefs?: number
}

export const MFLUX_DEFAULT_PATH = path.join(os.homedir(), 'Models', 'flux2-klein-4b_8bit')
/** The edit tool takes few reference images before quality and memory fall off. */
const MAX_REFS = 2
/** Caps MLX's own buffer cache, as Darkroom does, so it cannot crowd out the weights. */
const MLX_CACHE_GB = '2.5'

/**
 * Each render is a process that loads the whole model (about 8 GB at 8-bit). Two at once
 * pushed an 18 GB Mac to 27 GB and deep swap, so renders in this process wait their turn,
 * whatever concurrency the pipeline asks for.
 */
let queue: Promise<unknown> = Promise.resolve()
function oneAtATime<T>(job: () => Promise<T>): Promise<T> {
  const next = queue.then(job, job)
  queue = next.catch(() => undefined)
  return next
}

const defaultRun: Runner = (bin, args, env) =>
  new Promise((resolve, reject) => {
    execFile(bin, args, { env, maxBuffer: 16 * 1024 * 1024, timeout: 15 * 60_000 }, (err, stdout, stderr) => {
      const out = `${stdout}\n${stderr}`
      if (err) reject(Object.assign(err, { output: out }))
      else resolve(out)
    })
  })

/** About `mp` megapixels (default 1), both sides multiples of 64. */
export function mfluxSize(aspect: Aspect, mp = 1): { w: number; h: number } {
  const [a, b] = aspect.split(':').map(Number) as [number, number]
  const r = a / b
  const snap = (n: number) => Math.max(256, Math.round(n / 64) * 64)
  const px = 1024 * 1024 * mp
  return { w: snap(Math.sqrt(px * r)), h: snap(Math.sqrt(px / r)) }
}

function classify(err: unknown, model: string): ProviderError {
  const e = err as NodeJS.ErrnoException & { output?: string }
  const out = e.output ?? ''
  if (e.code === 'ENOENT') {
    return new ProviderError('auth', 'mflux', 'mflux: mflux-generate-flux2 is not installed (uv tool install mflux)')
  }
  if (/No safetensors files found|FileNotFoundError|does not exist/.test(out)) {
    const line = out.split('\n').find((l) => /Error/.test(l))?.trim() ?? ''
    return new ProviderError('model-not-found', 'mflux', `mflux: weights for ${model} are missing or incomplete. ${line}`)
  }
  if (/LocalEntryNotFoundError|offline mode/i.test(out)) {
    return new ProviderError('model-not-found', 'mflux', 'mflux: a model file is not on disk, and downloads are off')
  }
  const tail = out.trim().split('\n').slice(-2).join(' ').slice(0, 300)
  return new ProviderError('server', 'mflux', `mflux: render failed. ${tail}`)
}

/** FLUX.2 Klein on this machine through the mflux CLI. Never downloads: HF_HUB_OFFLINE is forced on. */
export function mfluxImage(o: MfluxOptions = {}): ImageProvider {
  const modelPath = o.modelPath ?? MFLUX_DEFAULT_PATH
  const model = o.baseModel ?? 'flux2-klein-4b'
  const run = o.run ?? defaultRun
  // Defaults sized for a 16 to 18 GB Mac: one reference and 0.6 MP keep a render well under memory.
  // MFLUX_MAX_REFS and MFLUX_MEGAPIXELS raise them on a bigger machine.
  const maxRefs = Math.min(MAX_REFS, Math.max(1, o.maxRefs ?? 1))
  const megapixels = o.megapixels ?? 0.6
  const usage = { inTokens: 0, outTokens: 0, images: 1 }

  async function render(prompt: string, aspect: Aspect, refs: Buffer[]) {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'panelsmith-mflux-'))
    try {
      const refPaths: string[] = []
      for (const [i, png] of refs.slice(0, maxRefs).entries()) {
        const p = path.join(dir, `ref-${i}.png`)
        await writeFile(p, png)
        refPaths.push(p)
      }
      const out = path.join(dir, 'out.png')
      const { w, h } = mfluxSize(aspect, megapixels)
      const args = ['--model', modelPath, '--base-model', model, '--prompt', prompt]
      args.push('--width', String(w), '--height', String(h), '--steps', String(o.steps ?? 4))
      args.push('--seed', String(Math.floor(Math.random() * 2 ** 31)), '--output', out)
      args.push('--low-ram', '--mlx-cache-limit-gb', MLX_CACHE_GB)
      if (refPaths.length) args.push('--image-paths', ...refPaths)
      const bin = refPaths.length ? (o.editBin ?? 'mflux-generate-flux2-edit') : (o.bin ?? 'mflux-generate-flux2')
      try {
        await run(bin, args, { ...process.env, HF_HUB_OFFLINE: '1' })
      } catch (err) {
        throw classify(err, model)
      }
      return { png: await readFile(out), usage }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }

  return {
    id: 'mflux',
    model,
    maxRefs,
    // Refs are character sheets: give the edit model one figure per character, not the whole sheet.
    generate: (req) => oneAtATime(() => render(req.prompt, req.aspect, req.refs.map(cropToFirstFigure))),
    edit: (req) =>
      oneAtATime(() => render(req.instruction, '1:1', [req.image, ...req.refs.map(cropToFirstFigure)].slice(0, maxRefs))),
  }
}
