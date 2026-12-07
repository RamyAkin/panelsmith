import { z } from 'zod'
import { DEFAULT_MODELS, chooseProviders } from '../config'
import type { Env, ImageProviderId, LLMProviderId } from '../config'
import { fakeImage, fakeLLM } from '../providers/fake'
import { mfluxImage } from '../providers/mflux'
import { OLLAMA_DEFAULT_MODEL, OLLAMA_PREFIX, ollamaLLM } from '../providers/ollama'
import { getImage, getLLM } from '../providers/registry'
import { ProviderError } from '../providers/retry'
import type { ImageProvider, LLMProvider } from '../providers/types'
import { fakeScriptReply } from './fake-script'

export const LLM_IDS = ['anthropic', 'openai-compatible', 'gemini', 'ollama', 'fake'] as const
export const IMAGE_IDS = ['gemini-image', 'openai-image', 'mflux', 'fake'] as const

/** Optional provider picks that the browser sends with a call. */
export const picksSchema = z.object({
  llm: z.enum(LLM_IDS).optional(),
  image: z.enum(IMAGE_IDS).optional(),
})
export type Picks = z.infer<typeof picksSchema>

export const KEY_NAMES = ['ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'OPENAI_API_KEY'] as const
type KeyName = (typeof KEY_NAMES)[number]

const LLM_KEY: Record<LLMProviderId, KeyName | null> = {
  anthropic: 'ANTHROPIC_API_KEY',
  gemini: 'GEMINI_API_KEY',
  'openai-compatible': 'OPENAI_API_KEY',
  ollama: null,
  fake: null,
}
const IMAGE_KEY: Record<ImageProviderId, KeyName | null> = {
  'gemini-image': 'GEMINI_API_KEY',
  'openai-image': 'OPENAI_API_KEY',
  mflux: null,
  fake: null,
}

/** PROVIDERS=fake or PANELSMITH_FAKE=1 forces fakes everywhere. */
export function isFake(env: Env = process.env): boolean {
  return env.PROVIDERS === 'fake' || env.PANELSMITH_FAKE === '1'
}

/** Which keys are set. Booleans only: a value never leaves this function. */
export function keyPresence(env: Env = process.env): Record<string, boolean> {
  return {
    ...Object.fromEntries(KEY_NAMES.map((k) => [k, Boolean(env[k])])),
    ANTHROPIC_BASE_URL: Boolean(env.ANTHROPIC_BASE_URL),
    OPENAI_BASE_URL: Boolean(env.OPENAI_BASE_URL),
  }
}

export function defaultPicks(env: Env = process.env): { llm: LLMProviderId; image: ImageProviderId } {
  return isFake(env) ? { llm: 'fake', image: 'fake' } : chooseProviders(env)
}

export function modelFor(kind: 'llm' | 'image', id: string, env: Env = process.env): string {
  if (id === 'fake') return kind === 'llm' ? 'fake-llm' : 'fake-image'
  const models: Record<string, string> = {
    anthropic: DEFAULT_MODELS.anthropic,
    gemini: DEFAULT_MODELS.gemini,
    'openai-compatible': env.OPENAI_MODEL || DEFAULT_MODELS.openai,
    'gemini-image': DEFAULT_MODELS.geminiImage,
    'openai-image': env.OPENAI_IMAGE_MODEL || DEFAULT_MODELS.openaiImage,
    mflux: 'flux2-klein-4b',
    ollama: OLLAMA_PREFIX + (env.OLLAMA_MODEL || OLLAMA_DEFAULT_MODEL),
  }
  return models[id]!
}

/** The registry picks by which keys exist, so keep only the key of the provider asked for. */
function envFor(key: KeyName | null, env: Env): Env {
  return {
    ...env,
    PROVIDERS: undefined,
    ANTHROPIC_API_KEY: undefined,
    GEMINI_API_KEY: undefined,
    OPENAI_API_KEY: undefined,
    ...(key ? { [key]: env[key] } : {}),
  }
}

function need(id: string, key: KeyName | null, env: Env): void {
  if (key && !env[key]) throw new ProviderError('auth', id, `${id}: ${key} is not set`)
}

export function resolveLLM(picks: Picks, ctx: { topic: string; panelCount?: number }, env: Env = process.env): LLMProvider {
  const id = isFake(env) ? 'fake' : (picks.llm ?? defaultPicks(env).llm)
  if (id === 'fake') return fakeLLM({ respond: fakeScriptReply(ctx.topic, ctx.panelCount ?? 5) })
  // Local, like mflux below: no key, so build it directly.
  if (id === 'ollama') return ollamaLLM({ model: env.OLLAMA_MODEL || undefined, visionModel: env.OLLAMA_VISION_MODEL || undefined, baseUrl: env.OLLAMA_HOST || undefined })
  need(id, LLM_KEY[id], env)
  return getLLM(envFor(LLM_KEY[id], env))
}

export function resolveImage(picks: Picks, env: Env = process.env): ImageProvider {
  const id = isFake(env) ? 'fake' : (picks.image ?? defaultPicks(env).image)
  if (id === 'fake') return fakeImage()
  // Local: no key, so the key-driven registry would never pick it. Build it directly.
  if (id === 'mflux')
    return mfluxImage({
      modelPath: env.MFLUX_MODEL || undefined,
      megapixels: env.MFLUX_MEGAPIXELS ? Number(env.MFLUX_MEGAPIXELS) : undefined,
      maxRefs: env.MFLUX_MAX_REFS ? Number(env.MFLUX_MAX_REFS) : undefined,
    })
  // A server on OPENAI_IMAGE_BASE_URL (often local) may take no key.
  if (id === 'openai-image' && env.OPENAI_IMAGE_BASE_URL) return getImage({ ...envFor(IMAGE_KEY[id], env), MFLUX_MODEL: undefined, OPENAI_API_KEY: env.OPENAI_API_KEY ?? '' })
  need(id, IMAGE_KEY[id], env)
  return getImage(envFor(IMAGE_KEY[id], env))
}

/** The text model for best-effort steps such as the panel check: null when none is usable. */
export function tryResolveLLM(picks: Picks, ctx: { topic: string }, env: Env = process.env): LLMProvider | null {
  try {
    return resolveLLM(picks, ctx, env)
  } catch {
    return null
  }
}
