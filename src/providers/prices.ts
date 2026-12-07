// List prices, USD. Unverified: check each entry against the provider's pricing
// page before relying on it. Free tiers may apply. A model missing from this
// table is "unknown" (usd: null) and is never counted as $0.

export const PRICES_AS_OF = '2026-12-03'

export interface ModelPrice {
  /** USD per million input tokens. */
  inPerMTok?: number
  /** USD per million output tokens. */
  outPerMTok?: number
  /** USD per generated image. */
  perImage?: number
}

export const PRICES: Record<string, ModelPrice> = {
  // Fakes cost nothing, so $0 is accurate here.
  'fake-llm': { inPerMTok: 0, outPerMTok: 0 },
  'fake-image': { perImage: 0 },
  // Anthropic first-party list prices (claude-api reference, cached 2026-11-03).
  'claude-opus-5-5': { inPerMTok: 4, outPerMTok: 20 },
  'claude-sonnet-5-5': { inPerMTok: 2, outPerMTok: 10 },
  // Haiku 5.5 rises to $0.50 / $2.50 above 100K-token prompts; script prompts stay far below that.
  'claude-haiku-5-5': { inPerMTok: 0.1, outPerMTok: 0.5 },
  'claude-sonnet-4-5': { inPerMTok: 3, outPerMTok: 15 },
  'gemini-2.5-flash': { inPerMTok: 0.3, outPerMTok: 2.5 },
  'gemini-2.5-flash-image': { inPerMTok: 0.3, perImage: 0.039 },
  // Runs on this machine through mflux: no API charge.
  'flux2-klein-4b': { inPerMTok: 0, outPerMTok: 0, perImage: 0 },
}
