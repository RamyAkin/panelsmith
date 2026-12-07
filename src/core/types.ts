// FROZEN after WP1 merge. Changes go through the orchestrator.

export const SCHEMA_VERSION = 1

/** File name under a project's images/ folder, e.g. "panel-ab12cd-2.png". */
export type ImageRef = string

/** Aspect ratios image providers accept. Layout snaps slot shapes to the nearest one. */
export type Aspect = '1:1' | '2:3' | '3:2' | '3:4' | '4:3' | '9:16' | '16:9'

export type StylePresetId = 'manga-bw' | 'western-ink' | 'webtoon-soft' | 'storybook' | 'noir'
export type ProjectFormat = 'page' | 'webtoon'
export type ReadingDirection = 'ltr' | 'rtl'
export type LetteringCase = 'upper' | 'sentence'

export type ShotType =
  | 'establishing'
  | 'wide'
  | 'medium'
  | 'close-up'
  | 'extreme-close-up'
  | 'over-shoulder'

export type PanelStatus = 'empty' | 'drawing' | 'done' | 'error' | 'stale'
export type BubbleKind = 'speech' | 'thought' | 'caption' | 'shout' | 'sfx'
export type CostStep = 'script' | 'sheet' | 'panel' | 'check' | 'edit'

/** Panel-normalised point (0..1 on both axes). */
export interface Point {
  x: number
  y: number
}

/** Panel-normalised rectangle (0..1 on both axes). */
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface Usage {
  inTokens: number
  outTokens: number
  images: number
}

export interface CostEntry {
  /** ISO timestamp. */
  at: string
  step: CostStep
  /** Character id (sheet), panel id (panel, check, edit) or project id (script). */
  targetId: string
  provider: string
  model: string
  inTokens: number
  outTokens: number
  images: number
  /** null means the model is not in the price table: "unknown", never 0. */
  usd: number | null
}

export interface CharacterLook {
  hair: string
  build: string
  outfit: string
  colours: string
}

export interface Character {
  id: string
  name: string
  role: string
  look: CharacterLook
  sheet: ImageRef | null
  sheetHistory: ImageRef[]
}

export interface HeadPoint extends Point {
  characterId: string
  /** The head's bounding box, panel-normalised. Bubbles keep off it. */
  box?: Rect
}

export interface CheckResult {
  ok: boolean
  issues: string[]
  textDetected: boolean
  /** Head positions, panel-normalised. Used as speech-tail anchors. */
  heads: HeadPoint[]
  /** Old checks only: every figure counted, bystanders included. Not used for redraws any more. */
  figures?: number
  /** How many times each cast member (by id) appears. More than 1 means the model drew them twice. */
  copies?: Record<string, number>
  /** Hands and the things they hold or touch, panel-normalised. Bubbles try to keep off them. */
  avoid?: Rect[]
}

export interface Bubble {
  id: string
  kind: BubbleKind
  characterId: string | null
  text: string
  /** Reading order within the panel, 0-based. */
  order: number
  /** null = auto placement. */
  box: Rect | null
  /** null = auto from the speaker anchor. */
  tail: Point | null
  /** null = auto. */
  fontSize: number | null
}

export interface Panel {
  id: string
  /** Index of the template slot this panel fills. */
  slot: number
  shot: ShotType
  description: string
  /** Character ids, left to right. */
  characterIds: string[]
  aspect: Aspect
  image: ImageRef | null
  imageHistory: ImageRef[]
  status: PanelStatus
  check: CheckResult | null
  bubbles: Bubble[]
}

export interface Page {
  id: string
  index: number
  templateId: string
  panels: Panel[]
}

export interface Project {
  /** Slug, matches ^[a-z0-9-]{1,64}$. */
  id: string
  title: string
  topic: string
  /** ISO timestamp. */
  createdAt: string
  schemaVersion: typeof SCHEMA_VERSION
  style: { presetId: StylePresetId; extra: string }
  format: ProjectFormat
  readingDirection: ReadingDirection
  letteringCase: LetteringCase
  showFooter: boolean
  /** null = no cap. */
  budgetUsd: number | null
  /** Provider ids the comic was made with, so a reopened project keeps drawing with them. */
  providers?: { llm?: string; image?: string }
  characters: Character[]
  /** Multi-page comics only: one story beat per page, for the whole comic. `pages` holds those written so far. */
  outline?: string[]
  pages: Page[]
  ledger: CostEntry[]
}
