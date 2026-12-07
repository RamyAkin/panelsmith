import path from 'node:path'

/** Model IDs live here and in src/providers/prices.ts, nowhere else. */
export const DEFAULT_MODELS = {
  anthropic: 'claude-sonnet-5-5',
  // gemini-2.5-flash returns 404 for keys created after its withdrawal (checked 2026-12-03).
  gemini: 'gemini-3.5-flash',
  geminiImage: 'gemini-2.5-flash-image',
  openai: 'gpt-4.1',
  openaiImage: 'gpt-image-1',
} as const

export const DEFAULT_BASE_URLS = {
  anthropic: 'https://api.anthropic.com',
  gemini: 'https://generativelanguage.googleapis.com',
  openai: 'https://api.openai.com/v1',
} as const

export const PAGE_PANELS = { min: 4, max: 6 } as const
/** Pages in one comic. Above 1 the script is an outline plus one call per page. */
export const PAGE_COUNT = { min: 1, max: 30 } as const

/** Where projects are stored. Read on every call so tests can change DATA_DIR. */
export function getDataDir(): string {
  return path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'projects'))
}

export type Env = Record<string, string | undefined>

export type LLMProviderId = 'anthropic' | 'openai-compatible' | 'gemini' | 'ollama' | 'fake'
export type ImageProviderId = 'gemini-image' | 'openai-image' | 'mflux' | 'fake'

export interface ProviderChoice {
  llm: LLMProviderId
  image: ImageProviderId
}

/**
 * PROVIDERS=fake forces fakes. Otherwise the first key found decides, except that local models
 * chosen on purpose come first: OLLAMA_MODEL makes Ollama the text default and MFLUX_MODEL makes
 * mflux the image default. They cost nothing per call. OPENAI_IMAGE_BASE_URL (an images server,
 * often local) comes next for images.
 */
export function chooseProviders(env: Env = process.env): ProviderChoice {
  if (env.PROVIDERS === 'fake') return { llm: 'fake', image: 'fake' }
  const llm: LLMProviderId = env.OLLAMA_MODEL
    ? 'ollama'
    : env.ANTHROPIC_API_KEY
    ? 'anthropic'
    : env.GEMINI_API_KEY
      ? 'gemini'
      : env.OPENAI_API_KEY
        ? 'openai-compatible'
        : 'fake'
  const image: ImageProviderId = env.MFLUX_MODEL
    ? 'mflux'
    : env.OPENAI_IMAGE_BASE_URL
      ? 'openai-image'
      : env.GEMINI_API_KEY
    ? 'gemini-image'
    : env.OPENAI_API_KEY
      ? 'openai-image'
      : 'fake'
  return { llm, image }
}
