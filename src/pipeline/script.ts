import { z } from 'zod'
import { MAX_BUBBLES_PER_PANEL, MAX_BUBBLE_CHARS } from '../core/schema'
import { newId } from '../core/ids'
import { withProject, loadProject } from '../core/storage'
import type { Bubble, BubbleKind, Character, Page, Panel, Project, ShotType, Usage } from '../core/types'
import { PAGE_COUNT, PAGE_PANELS } from '../config'
import { recordUsage } from '../providers/ledger'
import type { LLMProvider } from '../providers/types'
import { ESTIMATE, reserveBudget } from './budget'
import { SCRIPT_SYSTEM, outlinePrompt, pagePrompt, repairPrompt, scriptPrompt } from './prompts'

export class ScriptError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ScriptError'
  }
}

const SHOTS = ['establishing', 'wide', 'medium', 'close-up', 'extreme-close-up', 'over-shoulder'] as const
const KINDS = ['speech', 'thought', 'caption', 'shout', 'sfx'] as const

const characterSchema = z.object({
  name: z.string().min(1).max(60),
  role: z.string(),
  hair: z.string(),
  build: z.string(),
  outfit: z.string(),
  colours: z.string(),
})

const panelScriptSchema = z.object({
  shot: z.enum(SHOTS),
  description: z.string().min(1),
  characters: z.array(z.string()),
  bubbles: z
    .array(
      z.object({
        kind: z.enum(KINDS),
        speaker: z.string().nullable(),
        text: z.string().min(1).max(MAX_BUBBLE_CHARS),
      }),
    )
    .max(MAX_BUBBLES_PER_PANEL),
})
type PanelScript = z.infer<typeof panelScriptSchema>

/** Flags any panel that names someone outside the cast, as a speaker or in the picture. */
function knownNames(panels: PanelScript[], names: Set<string>, ctx: z.RefinementCtx): void {
  panels.forEach((p, i) => {
    for (const n of [...p.characters, ...p.bubbles.map((b) => b.speaker).filter((x): x is string => x !== null)]) {
      if (!names.has(n)) ctx.addIssue({ code: 'custom', path: ['panels', i], message: `unknown character "${n}"` })
    }
  })
}

const panelsSchema = z.array(panelScriptSchema).min(PAGE_PANELS.min).max(PAGE_PANELS.max)

export const scriptSchema = z
  .object({
    title: z.string().min(1).max(120),
    characters: z.array(characterSchema).min(1).max(4),
    panels: panelsSchema,
  })
  .superRefine((s, ctx) => knownNames(s.panels, new Set(s.characters.map((c) => c.name)), ctx))

/** A model asked for N beats sometimes writes a few more: keep the first N. Fewer is an error. */
export function outlineSchema(pageCount: number) {
  return z.object({
    title: z.string().min(1).max(120),
    characters: z.array(characterSchema).min(1).max(4),
    pages: z
      .array(z.string().min(1).max(600))
      .min(pageCount, `need exactly ${pageCount} page beats`)
      .transform((a) => a.slice(0, pageCount)),
  })
}
export type Outline = z.infer<ReturnType<typeof outlineSchema>>

export function pageScriptSchema(names: string[]) {
  return z.object({ panels: panelsSchema }).superRefine((s, ctx) => knownNames(s.panels, new Set(names), ctx))
}

export type Script = z.infer<typeof scriptSchema>

function parseJson<T>(reply: string, schema: z.ZodType<T>): T {
  let text = reply.trim()
  const fence = /```(?:json)?\s*([\s\S]*?)```/.exec(text)
  if (fence) text = fence[1]!.trim()
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end < start) throw new Error('reply contains no JSON object')
  return schema.parse(JSON.parse(text.slice(start, end + 1)))
}

function describe(e: unknown): string {
  if (e instanceof z.ZodError) return e.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')
  return (e as Error).message
}

export interface ScriptOptions {
  panelCount?: number
  maxTokens?: number
  /** Called with the usage of each LLM call as soon as it returns, so a failed script still gets billed in the ledger. */
  onUsage?: (u: Usage) => void
  /** Runs before the repair call, which is a second paid call. Throw to stop it (say, over budget). */
  beforeRepair?: () => Promise<void>
}

/** Asks for one JSON object that `schema` accepts. One repair retry that carries the error. Usage is summed over both calls. */
async function askJson<T>(
  llm: LLMProvider,
  prompt: string,
  schema: z.ZodType<T>,
  opts: ScriptOptions,
): Promise<{ value: T; usage: Usage }> {
  const maxTokens = opts.maxTokens ?? 4000
  const usage: Usage = { inTokens: 0, outTokens: 0, images: 0 }
  const add = (u: Usage) => {
    usage.inTokens += u.inTokens
    usage.outTokens += u.outTokens
    opts.onUsage?.(u)
  }

  const first = await llm.generate({ system: SCRIPT_SYSTEM, prompt, maxTokens })
  add(first.usage)
  try {
    return { value: parseJson(first.text, schema), usage }
  } catch (e) {
    await opts.beforeRepair?.()
    const second = await llm.generate({
      system: SCRIPT_SYSTEM,
      prompt: repairPrompt(prompt, first.text, describe(e)),
      maxTokens,
    })
    add(second.usage)
    try {
      return { value: parseJson(second.text, schema), usage }
    } catch (e2) {
      throw new ScriptError(`The model did not return a valid script after one repair try: ${describe(e2)}`)
    }
  }
}

/** Asks the LLM for a one-page script. */
export async function writeScript(
  llm: LLMProvider,
  topic: string,
  opts: ScriptOptions = {},
): Promise<{ script: Script; usage: Usage }> {
  const { value, usage } = await askJson(llm, scriptPrompt(topic, opts.panelCount ?? 5), scriptSchema, opts)
  return { script: value, usage }
}

/** Asks for the cast and one beat per page of a multi-page comic. */
export async function writeOutline(
  llm: LLMProvider,
  topic: string,
  pageCount: number,
  opts: ScriptOptions = {},
): Promise<{ outline: Outline; usage: Usage }> {
  const { value, usage } = await askJson(llm, outlinePrompt(topic, pageCount), outlineSchema(pageCount), opts)
  return { outline: value, usage }
}

/** Writes the next unwritten page of a project that has an outline. */
export async function writePage(
  llm: LLMProvider,
  project: Pick<Project, 'topic' | 'title' | 'characters' | 'outline' | 'pages'>,
  opts: ScriptOptions = {},
): Promise<{ panels: PanelScript[]; usage: Usage }> {
  const outline = project.outline ?? []
  const index = project.pages.length
  const prompt = pagePrompt({
    topic: project.topic,
    title: project.title,
    characters: project.characters,
    outline,
    index,
    previous: project.pages[index - 1]?.panels ?? null,
    names: Object.fromEntries(project.characters.map((c) => [c.id, c.name])),
  })
  const schema = pageScriptSchema(project.characters.map((c) => c.name))
  const { value, usage } = await askJson(llm, prompt, schema, opts)
  return { panels: value.panels, usage }
}

function toCharacters(list: z.infer<typeof characterSchema>[]): Character[] {
  return list.map((c) => ({
    id: newId('char'),
    name: c.name,
    role: c.role,
    look: { hair: c.hair, build: c.build, outfit: c.outfit, colours: c.colours },
    sheet: null,
    sheetHistory: [],
  }))
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * The panel's cast as listed, plus anyone the description names but the list leaves out. "Kenji's
 * eyes lock onto Ren" with only Kenji listed sends the image model no sheet for Ren, and it fills
 * the gap with a second man who looks like Kenji: to the check, Kenji drawn twice.
 */
export function panelCast(p: Pick<PanelScript, 'characters' | 'description'>, names: string[]): string[] {
  const named = names
    .map((n) => ({ n, at: p.description.search(new RegExp(`\\b${escapeRe(n)}\\b`)) }))
    .filter(({ n, at }) => at >= 0 && !p.characters.includes(n))
    .sort((a, b) => a.at - b.at)
    .map(({ n }) => n)
  return [...p.characters, ...named]
}

/** Script panels to a page. Aspects are a placeholder until a template is assigned. */
function toPage(panels: PanelScript[], characters: Character[], index: number): Page {
  const idOf = (name: string) => characters.find((c) => c.name === name)!.id
  return {
    id: newId('page'),
    index,
    templateId: 'unassigned',
    panels: panels.map(
      (p, i): Panel => ({
        id: newId('panel'),
        slot: i,
        shot: p.shot as ShotType,
        description: p.description,
        characterIds: panelCast(p, characters.map((c) => c.name)).map(idOf),
        aspect: '3:4',
        image: null,
        imageHistory: [],
        status: 'empty',
        check: null,
        bubbles: p.bubbles.map(
          (b, order): Bubble => ({
            id: newId('bubble'),
            kind: b.kind as BubbleKind,
            characterId: b.speaker === null ? null : idOf(b.speaker),
            text: b.text,
            order,
            box: null,
            tail: null,
            fontSize: null,
          }),
        ),
      }),
    ),
  }
}

/** Turns a validated one-page script into characters and one page. */
export function scriptToProject(script: Script): { title: string; characters: Character[]; pages: Page[] } {
  const characters = toCharacters(script.characters)
  return { title: script.title, characters, pages: [toPage(script.panels, characters, 0)] }
}

type Billing = Pick<ScriptOptions, 'onUsage' | 'beforeRepair'>

/**
 * Runs one script call (plus its repair, if any) under the budget: reserve first, record usage in
 * the ledger even when the call fails, and check the budget again before the repair call.
 */
async function billed<T>(projectId: string, llm: LLMProvider, call: (b: Billing) => Promise<T>): Promise<T> {
  let release = await reserveBudget(projectId, llm.model, ESTIMATE.script)
  let spent: Usage = { inTokens: 0, outTokens: 0, images: 0 }
  let pending = false
  /** Moves the usage so far into the ledger, so a later budget check counts it. */
  const flush = async () => {
    if (!pending) return
    const usage = spent
    spent = { inTokens: 0, outTokens: 0, images: 0 }
    pending = false
    await recordUsage(projectId, { step: 'script', targetId: projectId, provider: llm.id, model: llm.model, usage })
  }
  try {
    return await call({
      onUsage: (u) => {
        pending = true
        spent.inTokens += u.inTokens
        spent.outTokens += u.outTokens
      },
      // The repair is a second paid call: record the first, then check the budget again.
      beforeRepair: async () => {
        await flush()
        await release()
        release = async () => undefined
        release = await reserveBudget(projectId, llm.model, ESTIMATE.script)
      },
    })
  } finally {
    try {
      await flush()
    } finally {
      await release()
    }
  }
}

export type RunScriptOptions = ScriptOptions & {
  assign?: (page: Page) => Page
  /** Pages in the whole comic. Above 1 the comic gets an outline and its pages are written one call at a time. */
  pageCount?: number
}

/**
 * Step 1: topic to script, saved to the project, cost recorded.
 * One page: writes it, replacing any earlier script. Multi-page: each call does the next step, first
 * the outline and cast, then one more page. A project with an outline stays multi-page.
 * `assign` is the caller's template picker (assignTemplate from src/layout); this module does not import layout.
 */
export async function runScript(projectId: string, llm: LLMProvider, opts: RunScriptOptions = {}): Promise<Project> {
  const before = await loadProject(projectId)
  const pageCount = Math.min(PAGE_COUNT.max, Math.max(PAGE_COUNT.min, opts.pageCount ?? 1))
  const fit = (page: Page) => (opts.assign ? opts.assign(page) : page)

  if (!before.outline && pageCount === 1) {
    const script = await billed(projectId, llm, async (b) => (await writeScript(llm, before.topic, { ...opts, ...b })).script)
    const made = scriptToProject(script)
    return withProject(projectId, (p) => {
      p.title = made.title
      p.characters = made.characters
      p.pages = made.pages.map(fit)
      return p
    })
  }

  if (!before.outline || before.characters.length === 0) {
    const outline = await billed(projectId, llm, async (b) => (await writeOutline(llm, before.topic, pageCount, { ...opts, ...b })).outline)
    return withProject(projectId, (p) => {
      p.title = outline.title
      p.characters = toCharacters(outline.characters)
      p.outline = outline.pages
      p.pages = []
      return p
    })
  }

  const index = before.pages.length
  if (index >= before.outline.length) return before
  const panels = await billed(projectId, llm, async (b) => (await writePage(llm, before, { ...opts, ...b })).panels)
  return withProject(projectId, (p) => {
    // Another tab or the CLI wrote this page while the model was busy: keep theirs.
    if (p.pages.length === index) p.pages.push(fit(toPage(panels, p.characters, index)))
    return p
  })
}
