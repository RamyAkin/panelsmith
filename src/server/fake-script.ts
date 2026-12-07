import { PAGE_PANELS } from '../config'
import type { LLMRequest } from '../providers/types'

const SHOTS = ['establishing', 'medium', 'close-up', 'wide', 'medium', 'close-up'] as const
const CAST = [
  { name: 'Mika', role: 'hero', hair: 'short black hair', build: 'slim', outfit: 'green jacket', colours: 'green, black' },
  { name: 'Pip', role: 'sidekick', hair: 'none', build: 'small and round', outfit: 'yellow scarf', colours: 'yellow, white' },
]

function fakePanels(topic: string, n: number) {
  const lines = ['Where am I?', 'Follow me.', 'Is this really happening?', 'Hold on tight!', 'We did it.', 'Again!']
  return Array.from({ length: n }, (_, i) => ({
    shot: SHOTS[i],
    description: `Panel ${i + 1} of the story: ${topic}`,
    characters: i % 2 === 0 ? ['Mika'] : ['Mika', 'Pip'],
    bubbles: [{ kind: 'speech', speaker: i % 2 === 0 ? 'Mika' : 'Pip', text: lines[i] }],
  }))
}

/** A valid one-page script for the fake LLM, so the whole pipeline runs with no key. */
export function fakeScript(topic: string, panelCount: number): string {
  const n = Math.min(PAGE_PANELS.max, Math.max(PAGE_PANELS.min, panelCount))
  return JSON.stringify({ title: topic.slice(0, 60) || 'Demo comic', characters: CAST, panels: fakePanels(topic, n) })
}

/** Fake LLM replies for every script prompt: one-page script, multi-page outline, or one page of it. */
export function fakeScriptReply(topic: string, panelCount: number): (req: LLMRequest) => string {
  return (req) => {
    const outline = /^Plan a (\d+)-page manga/.exec(req.prompt)
    if (outline) {
      const pages = Array.from({ length: Number(outline[1]) }, (_, i) => `Beat ${i + 1}: ${topic}`)
      return JSON.stringify({ title: topic.slice(0, 60) || 'Demo comic', characters: CAST, pages })
    }
    const page = /^Write page (\d+) of/.exec(req.prompt)
    // Pages vary in length, as a real script's would: 4, 5, 6, 4, ...
    if (page) return JSON.stringify({ panels: fakePanels(topic, 4 + ((Number(page[1]) - 1) % 3)) })
    return fakeScript(topic, panelCount)
  }
}
