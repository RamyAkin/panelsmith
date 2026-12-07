import { z } from 'zod'
import type {
  Aspect,
  Bubble,
  Character,
  CheckResult,
  CostEntry,
  Page,
  Panel,
  Project,
  Usage,
} from './types'

/** Lettering capacity caps, enforced when validating a generated script. */
export const MAX_BUBBLES_PER_PANEL = 3
export const MAX_BUBBLE_CHARS = 140

export const PROJECT_ID_RE = /^[a-z0-9-]{1,64}$/
export const IMAGE_REF_RE = /^[A-Za-z0-9_-]{1,100}\.png$/

const unit = z.number().min(0).max(1)

export const imageRefSchema = z.string().regex(IMAGE_REF_RE)
export const aspectSchema: z.ZodType<Aspect> = z.enum(['1:1', '2:3', '3:2', '3:4', '4:3', '9:16', '16:9'])
const pointSchema = z.object({ x: unit, y: unit })
const rectSchema = z.object({ x: unit, y: unit, w: unit, h: unit })

export const usageSchema: z.ZodType<Usage> = z.object({
  inTokens: z.number().int().min(0),
  outTokens: z.number().int().min(0),
  images: z.number().int().min(0),
})

export const costEntrySchema: z.ZodType<CostEntry> = z.object({
  at: z.string(),
  step: z.enum(['script', 'sheet', 'panel', 'check', 'edit']),
  targetId: z.string(),
  provider: z.string(),
  model: z.string(),
  inTokens: z.number().int().min(0),
  outTokens: z.number().int().min(0),
  images: z.number().int().min(0),
  usd: z.number().min(0).nullable(),
})

export const characterSchema: z.ZodType<Character> = z.object({
  id: z.string().min(1),
  name: z.string(),
  role: z.string(),
  look: z.object({ hair: z.string(), build: z.string(), outfit: z.string(), colours: z.string() }),
  sheet: imageRefSchema.nullable(),
  sheetHistory: z.array(imageRefSchema),
})

export const checkResultSchema: z.ZodType<CheckResult> = z.object({
  ok: z.boolean(),
  issues: z.array(z.string()),
  textDetected: z.boolean(),
  heads: z.array(z.object({ characterId: z.string(), x: unit, y: unit, box: rectSchema.optional() })),
  figures: z.number().int().min(0).optional(),
  copies: z.record(z.string(), z.number().int().min(0)).optional(),
  avoid: z.array(rectSchema).optional(),
})

export const bubbleSchema: z.ZodType<Bubble> = z.object({
  id: z.string().min(1),
  kind: z.enum(['speech', 'thought', 'caption', 'shout', 'sfx']),
  characterId: z.string().nullable(),
  text: z.string(),
  order: z.number().int().min(0),
  box: rectSchema.nullable(),
  tail: pointSchema.nullable(),
  fontSize: z.number().positive().nullable(),
})

export const panelSchema: z.ZodType<Panel> = z.object({
  id: z.string().min(1),
  slot: z.number().int().min(0),
  shot: z.enum(['establishing', 'wide', 'medium', 'close-up', 'extreme-close-up', 'over-shoulder']),
  description: z.string(),
  characterIds: z.array(z.string()),
  aspect: aspectSchema,
  image: imageRefSchema.nullable(),
  imageHistory: z.array(imageRefSchema),
  status: z.enum(['empty', 'drawing', 'done', 'error', 'stale']),
  check: checkResultSchema.nullable(),
  bubbles: z.array(bubbleSchema),
})

export const pageSchema: z.ZodType<Page> = z.object({
  id: z.string().min(1),
  index: z.number().int().min(0),
  templateId: z.string(),
  panels: z.array(panelSchema),
})

export const projectSchema: z.ZodType<Project> = z.object({
  id: z.string().regex(PROJECT_ID_RE),
  title: z.string(),
  topic: z.string(),
  createdAt: z.string(),
  schemaVersion: z.literal(1),
  style: z.object({
    presetId: z.enum(['manga-bw', 'western-ink', 'webtoon-soft', 'storybook', 'noir']),
    extra: z.string(),
  }),
  format: z.enum(['page', 'webtoon']),
  readingDirection: z.enum(['ltr', 'rtl']),
  letteringCase: z.enum(['upper', 'sentence']),
  showFooter: z.boolean(),
  budgetUsd: z.number().min(0).nullable(),
  providers: z.object({ llm: z.string().max(40).optional(), image: z.string().max(40).optional() }).optional(),
  characters: z.array(characterSchema),
  outline: z.array(z.string().max(600)).max(30).optional(),
  pages: z.array(pageSchema),
  ledger: z.array(costEntrySchema),
})
