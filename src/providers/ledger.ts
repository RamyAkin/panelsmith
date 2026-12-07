import { withProject } from '../core/storage'
import type { CostEntry, CostStep, Project, Usage } from '../core/types'
import { OLLAMA_PREFIX } from './ollama'
import { PRICES } from './prices'
import type { ModelPrice } from './prices'

const LOCAL: ModelPrice = { inPerMTok: 0, outPerMTok: 0 }

/**
 * Cost in USD, or null when the model is unknown or the table lacks a price
 * for something the call used. Never returns 0 for "don't know".
 */
export function costUsd(model: string, usage: Usage, prices: Record<string, ModelPrice> = PRICES): number | null {
  // Any model served by Ollama runs on this machine: free per call, whatever its name.
  const p = prices[model] ?? (model.startsWith(OLLAMA_PREFIX) ? LOCAL : undefined)
  if (!p) return null
  let total = 0
  if (usage.inTokens > 0) {
    if (p.inPerMTok === undefined) return null
    total += (usage.inTokens / 1e6) * p.inPerMTok
  }
  if (usage.outTokens > 0) {
    if (p.outPerMTok === undefined) return null
    total += (usage.outTokens / 1e6) * p.outPerMTok
  }
  if (usage.images > 0) {
    if (p.perImage === undefined) return null
    total += usage.images * p.perImage
  }
  return total
}

export interface UsageRecord {
  step: CostStep
  targetId: string
  provider: string
  model: string
  usage: Usage
}

export function makeEntry(rec: UsageRecord, now: Date = new Date()): CostEntry {
  return {
    at: now.toISOString(),
    step: rec.step,
    targetId: rec.targetId,
    provider: rec.provider,
    model: rec.model,
    inTokens: rec.usage.inTokens,
    outTokens: rec.usage.outTokens,
    images: rec.usage.images,
    usd: costUsd(rec.model, rec.usage),
  }
}

/** Appends one ledger entry to the project, under the project lock. */
export async function recordUsage(projectId: string, rec: UsageRecord): Promise<CostEntry> {
  const entry = makeEntry(rec)
  await withProject(projectId, (p) => {
    p.ledger.push(entry)
  })
  return entry
}

/** Sum of known costs, plus how many entries had unknown cost. */
export function ledgerTotal(ledger: CostEntry[]): { usd: number; unknown: number } {
  let usd = 0
  let unknown = 0
  for (const e of ledger) {
    if (e.usd === null) unknown++
    else usd += e.usd
  }
  return { usd, unknown }
}

/** True if spending `nextUsd` more would pass the project's budget. Unknown (null) next cost never blocks. */
export function wouldExceedBudget(project: Project, nextUsd: number | null): boolean {
  if (project.budgetUsd === null || nextUsd === null) return false
  return ledgerTotal(project.ledger).usd + nextUsd > project.budgetUsd
}
