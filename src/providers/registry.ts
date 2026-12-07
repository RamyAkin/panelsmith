import { chooseProviders } from '../config'
import type { Env, ImageProviderId, LLMProviderId } from '../config'
import { anthropicLLM } from './anthropic'
import { fakeImage, fakeLLM } from './fake'
import { geminiLLM } from './gemini'
import { geminiImage } from './gemini-image'
import { ollamaLLM } from './ollama'
import { openaiCompatibleLLM } from './openai-compatible'
import { mfluxImage } from './mflux'
import { openaiImage } from './openai-image'
import { ProviderError } from './retry'
import type { ImageProvider, LLMProvider } from './types'

type Factory<T> = (env: Env) => T

const llmFactories: Partial<Record<LLMProviderId, Factory<LLMProvider>>> = {
  fake: () => fakeLLM(),
}
const imageFactories: Partial<Record<ImageProviderId, Factory<ImageProvider>>> = {
  fake: () => fakeImage(),
}

/** Registers a provider factory. The real ones are wired in at the bottom of this file. */
export function registerLLM(id: LLMProviderId, factory: Factory<LLMProvider>): void {
  llmFactories[id] = factory
}
export function registerImage(id: ImageProviderId, factory: Factory<ImageProvider>): void {
  imageFactories[id] = factory
}

export function getLLM(env: Env = process.env): LLMProvider {
  const { llm } = chooseProviders(env)
  const make = llmFactories[llm]
  if (!make) throw new Error(`LLM provider "${llm}" is not available. Set PROVIDERS=fake to run offline.`)
  return make(env)
}

export function getImage(env: Env = process.env): ImageProvider {
  const { image } = chooseProviders(env)
  const make = imageFactories[image]
  if (!make) throw new Error(`Image provider "${image}" is not available. Set PROVIDERS=fake to run offline.`)
  return make(env)
}

function key(env: Env, name: string, provider: string): string {
  const v = env[name]
  if (!v) throw new ProviderError('auth', provider, `${provider}: ${name} is not set`)
  return v
}

registerLLM('anthropic', (env) =>
  anthropicLLM({ apiKey: key(env, 'ANTHROPIC_API_KEY', 'anthropic'), baseUrl: env.ANTHROPIC_BASE_URL || undefined }),
)
registerLLM('openai-compatible', (env) =>
  openaiCompatibleLLM({
    apiKey: key(env, 'OPENAI_API_KEY', 'openai-compatible'),
    baseUrl: env.OPENAI_BASE_URL || undefined,
    model: env.OPENAI_MODEL || undefined,
  }),
)
registerLLM('gemini', (env) => geminiLLM({ apiKey: key(env, 'GEMINI_API_KEY', 'gemini'), model: env.GEMINI_MODEL || undefined }))
registerLLM('ollama', (env) => ollamaLLM({ model: env.OLLAMA_MODEL || undefined, visionModel: env.OLLAMA_VISION_MODEL || undefined, baseUrl: env.OLLAMA_HOST || undefined }))
registerImage('gemini-image', (env) =>
  geminiImage({ apiKey: key(env, 'GEMINI_API_KEY', 'gemini'), model: env.GEMINI_IMAGE_MODEL || undefined }),
)
registerImage('mflux', (env) =>
  mfluxImage({
    modelPath: env.MFLUX_MODEL || undefined,
    megapixels: env.MFLUX_MEGAPIXELS ? Number(env.MFLUX_MEGAPIXELS) : undefined,
    maxRefs: env.MFLUX_MAX_REFS ? Number(env.MFLUX_MAX_REFS) : undefined,
  }),
)
registerImage('openai-image', (env) =>
  openaiImage({
    // A local server on OPENAI_IMAGE_BASE_URL usually takes no key.
    apiKey: env.OPENAI_IMAGE_BASE_URL ? (env.OPENAI_API_KEY ?? '') : key(env, 'OPENAI_API_KEY', 'openai-image'),
    baseUrl: env.OPENAI_IMAGE_BASE_URL || undefined,
    model: env.OPENAI_IMAGE_MODEL || undefined,
  }),
)
