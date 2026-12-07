import type { Character, Panel, Project } from '../core/types'
import { MAX_BUBBLES_PER_PANEL, MAX_BUBBLE_CHARS } from '../core/schema'
import { stylePrompt } from './styles'

export const NO_TEXT = 'No text, no speech bubbles, no captions, no lettering, no watermark, no signature anywhere in the image.'

export const SCRIPT_SYSTEM =
  'You are a comic scriptwriter. You reply with one JSON object and nothing else: no prose, no code fences.'

const CHARACTER_SHAPE = '{ "name": string, "role": string, "hair": string, "build": string, "outfit": string, "colours": string }'

const PANEL_SHAPE = `{
    "shot": "establishing" | "wide" | "medium" | "close-up" | "extreme-close-up" | "over-shoulder",
    "description": string,
    "characters": [string],
    "bubbles": [{ "kind": "speech" | "thought" | "caption" | "shout" | "sfx", "speaker": string | null, "text": string }]
  }`

const LOOKS_RULE =
  "Describe each character's looks concretely (hair, build, outfit, colours) so an artist can draw them the same way every time."

const PANEL_RULES = `- "description" says what the picture shows: setting, action, framing. Refer to characters by name only and do not describe their looks again: those come from the character list. Do not put dialogue in it.
- At most ${MAX_BUBBLES_PER_PANEL} bubbles per panel, each at most ${MAX_BUBBLE_CHARS} characters. Keep lines short.
- "speaker" is a character name, or null for captions and sound effects.`

export function scriptPrompt(topic: string, panelCount: number): string {
  return `Write a one-page comic about: ${topic}

Return JSON with exactly this shape:
{
  "title": string,
  "characters": [${CHARACTER_SHAPE}],
  "panels": [${PANEL_SHAPE}]
}

Rules:
- Exactly ${panelCount} panels, in reading order, with a clear beginning, middle and end.
- 1 to 3 characters in total. "characters" in a panel lists names from the character list, left to right as they appear.
- ${LOOKS_RULE}
${PANEL_RULES}`
}

/** First call of a multi-page comic: the cast and one story beat per page. Pages are written later, one call each. */
export function outlinePrompt(topic: string, pageCount: number): string {
  // Left to itself a small model paces one shot per page ("close-up of the stall"), so 20 pages
  // cover a few minutes of story. Name where the turning points fall.
  const trouble = Math.max(1, Math.ceil(pageCount / 6))
  const climax = Math.max(1, pageCount - Math.max(1, Math.round(pageCount / 7)))
  return `Plan a ${pageCount}-page manga about: ${topic}

Return JSON with exactly this shape:
{
  "title": string,
  "characters": [${CHARACTER_SHAPE}],
  "pages": [string]
}

Rules:
- Exactly ${pageCount} entries in "pages", in reading order. Each says in one or two sentences what happens on that page.
- A page is a whole scene or a clear step of the story, told in 4 to 6 panels of action and dialogue. Never spend a page on one shot, a view or a mood: every page must change something.
- Pacing: the main characters meet or the trouble starts by page ${trouble}. The climax falls around page ${climax}. The last page resolves the story.
- Write each beat as events: who does what, and what changes because of it.
- 1 to 4 characters in total: the ones who recur. People who appear once stay unnamed and are not in this list.
- ${LOOKS_RULE}`
}

export interface PagePromptInput {
  topic: string
  title: string
  characters: Pick<Character, 'name' | 'role'>[]
  outline: string[]
  /** 0-based page being written. */
  index: number
  /** The page before, for continuity. Null on page 1. */
  previous: Pick<Panel, 'description' | 'bubbles' | 'characterIds'>[] | null
  /** Speaker names for the previous page's bubbles, by character id. */
  names?: Record<string, string>
}

/** One page of a multi-page comic, written with the whole outline and the page before in view. */
export function pagePrompt(i: PagePromptInput): string {
  const n = i.index + 1
  const total = i.outline.length
  const last = n === total
  const prev = i.previous
    ? `\nThe previous page, for continuity:\n${i.previous
        .map((p, k) => {
          const lines = p.bubbles.map((b) => `${b.characterId ? (i.names?.[b.characterId] ?? '?') : 'Caption'}: "${b.text}"`)
          return `- Panel ${k + 1}: ${p.description}${lines.length ? ` ${lines.join(' ')}` : ''}`
        })
        .join('\n')}\n`
    : ''
  return `Write page ${n} of ${total} of the manga "${i.title}", about: ${i.topic}

Characters (use these names only): ${i.characters.map((c) => `${c.name} (${c.role})`).join('; ')}.

Outline, one line per page:
${i.outline.map((beat, k) => `${k + 1}. ${beat}`).join('\n')}
${prev}
This page: ${i.outline[i.index]}

Return JSON with exactly this shape:
{
  "panels": [${PANEL_SHAPE}]
}

Rules:
- 4 to 6 panels, in reading order. Fewer, larger panels for big moments; more for conversation.
- Show only this page's part of the outline. Do not jump ahead.
- ${last ? 'This is the last page: end the story.' : 'End the page on a moment that makes the reader turn the page.'}
- "characters" in a panel lists names from the character list, left to right as they appear. Leave out unnamed extras.
${PANEL_RULES}`
}

export function repairPrompt(original: string, badReply: string, problem: string): string {
  return `${original}

Your previous reply was rejected.
Previous reply:
${badReply.slice(0, 6000)}

Problem:
${problem}

Reply again with the corrected JSON object only.`
}

function lookText(c: Character): string {
  const { hair, build, outfit, colours } = c.look
  return `${c.name} (${c.role}): ${hair}; ${build}; ${outfit}; ${colours}`
}

export function sheetPrompt(c: Character, project: Pick<Project, 'style'>): string {
  return `Character reference sheet (turnaround) for a comic character: ${lookText(c)}.
Show the same character in front view, three-quarter view and side view, plus three head close-ups with different expressions (neutral, happy, angry). Full body for the three views.
Plain white background, even lighting, consistent proportions and costume in every view.
Style: ${stylePrompt(project.style.presetId, project.style.extra)}.
${NO_TEXT}`
}

/**
 * `referenced` are the characters whose sheet is attached, in the order of the attached images.
 * Their looks come from the picture alone: a text description that disagrees with the sheet (say,
 * "a humanoid made of wind" for a sheet that shows a man in a cloak) makes the model draw both.
 */
export function panelPrompt(
  panel: Panel,
  characters: Character[],
  project: Pick<Project, 'style'>,
  referenced: Character[] = [],
): string {
  let cast = 'No recurring characters in this panel.'
  if (characters.length) {
    const lines = characters.map((c) => {
      const n = referenced.indexOf(c)
      return n >= 0
        ? `${c.name} is the person in reference image ${n + 1}: copy their face, hair, build and outfit exactly from it.`
        : `${lookText(c)}.`
    })
    cast = [
      `Characters, left to right: ${characters.map((c) => c.name).join(', ')}.`,
      ...lines,
      // Per character, not a head count: a scene may ask for bystanders or a crowd.
      characters.length === 1
        ? `${characters[0]!.name} appears exactly once: never draw them twice.`
        : `${characters.map((c) => c.name).join(' and ')} each appear exactly once: never draw any of them twice.`,
    ].join('\n')
  }
  return `Style: ${stylePrompt(project.style.presetId, project.style.extra)}.
Shot: ${panel.shot.replace(/-/g, ' ')}.
Scene: ${panel.description}
${cast}
${NO_TEXT}`
}
