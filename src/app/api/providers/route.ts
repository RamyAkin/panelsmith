import { PAGE_COUNT, PAGE_PANELS } from '../../../config'
import { ESTIMATE } from '../../../pipeline/budget'
import { costUsd } from '../../../providers/ledger'
import { IMAGE_IDS, LLM_IDS, defaultPicks, isFake, keyPresence, modelFor, picksSchema } from '../../../server/providers'
import { guard, json } from '../../../server/http'

/** Which keys exist (booleans only), the default picks, and a list-price estimate for the comic (`pages`, default 1). */
export function GET(req: Request): Promise<Response> {
  return guard(async () => {
    const q = new URL(req.url).searchParams
    const picks = picksSchema.parse({ llm: q.get('llm') || undefined, image: q.get('image') || undefined })
    const defaults = defaultPicks()
    const llm = picks.llm ?? defaults.llm
    const image = picks.image ?? defaults.image
    const panels = Math.min(PAGE_PANELS.max, Math.max(PAGE_PANELS.min, Number(q.get('panels')) || 5))
    const pages = Math.min(PAGE_COUNT.max, Math.max(PAGE_COUNT.min, Number(q.get('pages')) || 1))
    const assumedCharacters = 2
    const llmModel = modelFor('llm', isFake() ? 'fake' : llm)
    const imageModel = modelFor('image', isFake() ? 'fake' : image)
    // A longer comic: an outline call, one script call per page, and about `panels` panels a page.
    const scriptCalls = pages > 1 ? 1 + pages : 1
    const panelCalls = pages * panels
    const calls = scriptCalls + assumedCharacters + panelCalls
    // Fakes cost nothing, but the price table has no token price for the fake image model.
    const parts = isFake()
      ? Array.from({ length: calls }, () => 0)
      : [
          ...Array.from({ length: scriptCalls }, () => costUsd(llmModel, ESTIMATE.script)),
          ...Array.from({ length: assumedCharacters + panelCalls }, () => costUsd(imageModel, ESTIMATE.image)),
        ]
    return json({
      fake: isFake(),
      keys: keyPresence(),
      defaults,
      // mflux runs only on Apple Silicon Macs.
      options: { llm: LLM_IDS, image: process.platform === 'darwin' ? IMAGE_IDS : IMAGE_IDS.filter((id) => id !== 'mflux') },
      estimate: {
        usd: parts.reduce<number>((s, v) => s + (v ?? 0), 0),
        unknown: parts.filter((v) => v === null).length,
        calls: parts.length,
      },
    })
  })
}
