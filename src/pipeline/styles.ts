import type { StylePresetId } from '../core/types'

export interface StylePreset {
  id: StylePresetId
  label: string
  /** Appended to every image prompt. Generic descriptions only, no artist names. */
  prompt: string
  /** Black and white only: sheets and panels are turned to greyscale after drawing. */
  monochrome?: boolean
}

export const STYLE_PRESETS: Record<StylePresetId, StylePreset> = {
  'manga-bw': {
    id: 'manga-bw',
    label: 'Manga (black and white)',
    prompt: 'black and white manga, clean ink linework, screentone shading, dynamic composition, high contrast',
    monochrome: true,
  },
  'western-ink': {
    id: 'western-ink',
    label: 'Western ink',
    prompt: 'western comic book, bold black ink outlines, flat saturated colours, strong shadows',
  },
  'webtoon-soft': {
    id: 'webtoon-soft',
    label: 'Webtoon (soft)',
    prompt: 'webtoon, cel shading, soft gradients, clean thin outlines, bright pastel palette',
  },
  storybook: {
    id: 'storybook',
    label: 'Storybook',
    prompt: 'children storybook illustration, soft watercolour washes, gentle textures, warm light',
  },
  noir: {
    id: 'noir',
    label: 'Noir',
    prompt: 'noir comic, heavy black shadows, stark contrast, limited grey and red palette, moody lighting',
  },
}

export function stylePrompt(presetId: StylePresetId, extra: string): string {
  const base = STYLE_PRESETS[presetId].prompt
  return extra.trim() ? `${base}, ${extra.trim()}` : base
}
