// FROZEN after WP1 merge. Changes go through the orchestrator.
import type { Aspect, Usage } from '../core/types'

export type { Usage }

export interface LLMRequest {
  system: string
  prompt: string
  /** Images for vision calls (PNG). */
  images?: Buffer[]
  maxTokens: number
}

export interface LLMProvider {
  id: string
  model: string
  /**
   * Corner order of the boxes its vision model was trained to give: 'yx' is [ymin, xmin, ymax, xmax]
   * (Gemini, the default), 'xy' is [xmin, ymin, xmax, ymax] (Qwen-VL). Asked in the wrong order, a
   * model answers in its own anyway and every head lands on the wrong side of the panel.
   */
  boxOrder?: 'yx' | 'xy'
  generate(req: LLMRequest): Promise<{ text: string; usage: Usage }>
}

export interface ImageRequest {
  prompt: string
  /** Reference images (PNG), at most `maxRefs`. */
  refs: Buffer[]
  aspect: Aspect
}

export interface ImageEditRequest {
  image: Buffer
  instruction: string
  refs: Buffer[]
}

export interface ImageProvider {
  id: string
  model: string
  maxRefs: number
  generate(req: ImageRequest): Promise<{ png: Buffer; usage: Usage }>
  edit?(req: ImageEditRequest): Promise<{ png: Buffer; usage: Usage }>
}
