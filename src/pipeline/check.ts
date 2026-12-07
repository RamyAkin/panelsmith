import { z } from 'zod'
import { loadProject, readImage, withProject } from '../core/storage'
import type { CheckResult, Character, HeadPoint, Panel, Project, Rect } from '../core/types'
import { recordUsage } from '../providers/ledger'
import type { LLMProvider } from '../providers/types'
import { ESTIMATE, reserveBudget } from './budget'

const SYSTEM =
  'You locate characters in comic panels. Reply with JSON only, no prose and no code fences. ' +
  'Coordinates are integers from 0 to 1000, measured from the top-left of the image.'

const replySchema = z.object({
  heads: z.array(
    z.object({
      name: z.string(),
      /** Four corners on 0..1000, in the provider's box order. Anything else is dropped, not fatal. */
      box: z.array(z.number()),
    }),
  ),
  text: z.boolean().optional(),
  copies: z.record(z.string(), z.number().int().min(0)).optional(),
  avoid: z.array(z.array(z.number())).optional(),
})

type BoxOrder = NonNullable<LLMProvider['boxOrder']>

export function checkPrompt(cast: Character[], order: BoxOrder = 'yx'): string {
  const box = order === 'xy' ? '[xmin,ymin,xmax,ymax]' : '[ymin,xmin,ymax,xmax]'
  const who = cast.map((c) => `- ${c.name}: ${c.look.hair}; ${c.look.outfit}`).join('\n')
  return [
    'Find the head of each of these characters in the panel:',
    who,
    `In "name", write only the character's name, exactly one of: ${cast.map((c) => c.name).join(', ')}.`,
    'For each one you can see, give a box around the whole head (hair included).',
    'Skip a character who is not visible. If one character appears more than once, give the largest.',
    'Also say whether the picture contains any written words or lettering.',
    'Under "copies", say how many times each listed character appears in the picture. A second',
    'version of the same character counts, even translucent, ghostly, giant or partly in view.',
    'Bystanders, crowds and other unlisted people are not copies.',
    'Under "avoid", give boxes around the details the scene is about other than faces: hands doing',
    'something, and objects a character holds, touches or reaches for. At most 4; an empty list if none.',
    `Reply as {"heads":[{"name":"...","box":${box}}],"text":false,"copies":{${cast.map((c) => `"${c.name}":1`).join(',')}},"avoid":[${box}]}`,
  ].join('\n')
}

/**
 * The reply is under 300 tokens, but thinking models (Gemini 3.5 Flash) spend their reasoning out
 * of the same cap. At 600 a two-character panel came back cut off mid-JSON, so leave ample room.
 */
const CHECK_MAX_TOKENS = 4000

const unit = (n: number) => Math.min(1, Math.max(0, n / 1000))

/** A box on 0..1000 in the given order to a panel-normalised rect; null when it is malformed or has no area. */
function toRect(b: number[], order: BoxOrder): Rect | null {
  if (b.length !== 4 || !b.every(Number.isFinite)) return null
  const [a0, b0, a1, b1] = b.map(unit) as [number, number, number, number]
  const [x0, y0, x1, y1] = order === 'xy' ? [a0, b0, a1, b1] : [b0, a0, b1, a1]
  const r = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) }
  return r.w > 0 && r.h > 0 ? r : null
}

const norm = (s: string) => s.trim().toLowerCase()

/**
 * Finds the character a reply's name refers to. Models often echo the whole cast line
 * ("Gale: woven lightning; cloak of mist") instead of the bare name, so the text before a
 * colon or semicolon counts, and failing that a name that the reply starts with.
 */
function matchName(name: string, cast: Character[]): string | undefined {
  const full = norm(name)
  const head = norm(full.split(/[:;(]/)[0] ?? '')
  const exact = cast.find((c) => norm(c.name) === full || norm(c.name) === head)
  if (exact) return exact.id
  const prefixed = cast
    .filter((c) => head.startsWith(norm(c.name) + ' '))
    .sort((a, b) => b.name.length - a.name.length)
  return prefixed[0]?.id
}

/**
 * Turns the model's reply into heads keyed by character id. Unknown names and empty boxes are
 * dropped; a character found twice keeps the larger box, as the prompt asks.
 */
export function parseCheck(text: string, cast: Character[], order: BoxOrder = 'yx'): CheckResult {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  const reply = replySchema.parse(JSON.parse(text.slice(start, end + 1)))
  const best = new Map<string, HeadPoint>()
  for (const h of reply.heads) {
    const id = matchName(h.name, cast)
    if (!id) continue
    const box = toRect(h.box, order)
    if (!box) continue
    const prev = best.get(id)?.box
    if (prev && prev.w * prev.h >= box.w * box.h) continue
    best.set(id, { characterId: id, x: box.x + box.w / 2, y: box.y + box.h / 2, box })
  }
  const result: CheckResult = { ok: true, issues: [], textDetected: reply.text ?? false, heads: [...best.values()] }
  // Boxes over half the panel would push every bubble into the corners: drop them.
  const avoid = (reply.avoid ?? []).flatMap((b) => toRect(b, order) ?? []).filter((r) => r.w * r.h <= 0.5).slice(0, 4)
  if (avoid.length) result.avoid = avoid
  if (reply.copies) {
    const copies: Record<string, number> = {}
    for (const [name, n] of Object.entries(reply.copies)) {
      const id = matchName(name, cast)
      if (id) copies[id] = Math.max(copies[id] ?? 0, n)
    }
    result.copies = copies
    for (const c of cast) {
      if ((copies[c.id] ?? 0) > 1) {
        result.ok = false
        result.issues.push(`${c.name} drawn ${copies[c.id]} times`)
      }
    }
  }
  return result
}

function findPanel(project: Project, panelId: string): Panel {
  for (const page of project.pages) {
    const p = page.panels.find((x) => x.id === panelId)
    if (p) return p
  }
  throw new Error(`No panel ${panelId} in project ${project.id}`)
}

/**
 * Step 5: one vision call per drawn panel, to find where each character's head ended up, so
 * speech tails point at it and bubbles keep off it. Best effort: if the call or its reply fails,
 * the panel keeps check = null and lettering falls back to guessing from cast order.
 */
export async function checkPanel(projectId: string, panelId: string, llm: LLMProvider): Promise<CheckResult | null> {
  const project = await loadProject(projectId)
  const panel = findPanel(project, panelId)
  const cast = panel.characterIds.map((id) => project.characters.find((c) => c.id === id)).filter((c) => !!c)
  if (!panel.image || cast.length === 0) return null
  const release = await reserveBudget(projectId, llm.model, ESTIMATE.check)
  try {
    const png = await readImage(projectId, panel.image)
    const { text, usage } = await llm.generate({ system: SYSTEM, prompt: checkPrompt(cast, llm.boxOrder), images: [png], maxTokens: CHECK_MAX_TOKENS })
    await recordUsage(projectId, { step: 'check', targetId: panelId, provider: llm.id, model: llm.model, usage })
    let result: CheckResult
    try {
      result = parseCheck(text, cast, llm.boxOrder)
    } catch {
      return null
    }
    await withProject(projectId, (p) => {
      findPanel(p, panelId).check = result
    })
    return result
  } catch {
    return null
  } finally {
    await release()
  }
}
