import { costUsd, wouldExceedBudget } from '../providers/ledger'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { projectDir, withProject, withProjectLock } from '../core/storage'
import type { Usage } from '../core/types'

export class BudgetError extends Error {
  constructor(public readonly budgetUsd: number) {
    super(`Stopped before this call: it could pass the $${budgetUsd.toFixed(2)} budget`)
    this.name = 'BudgetError'
  }
}

/** Rough size of one call, used only to decide whether it could pass the budget. */
export const ESTIMATE = {
  script: { inTokens: 2_000, outTokens: 3_000, images: 0 },
  image: { inTokens: 1_000, outTokens: 0, images: 1 },
  check: { inTokens: 2_000, outTokens: 300, images: 0 },
} satisfies Record<string, Usage>

/** A project has a budget but the model has no price, so the cost of the call cannot be bounded. */
export class PriceUnknownError extends Error {
  constructor(public readonly model: string) {
    super(
      `No price for "${model}", so the budget cannot be enforced. Add it to src/providers/prices.ts, remove the budget, or set PANELSMITH_ALLOW_UNPRICED=1 (CLI: --allow-unpriced).`,
    )
    this.name = 'PriceUnknownError'
  }
}

/** A reservation older than this belongs to a call that died with its process. */
const RESERVATION_TTL_MS = 30 * 60_000

interface Reservation {
  id: string
  usd: number
  at: number
}

const reservedFile = (projectId: string) => path.join(projectDir(projectId), 'reserved.json')

/** Live reservations of calls that have started but are not in the ledger yet. Call under the project lock. */
async function readReserved(projectId: string): Promise<Reservation[]> {
  try {
    const list = JSON.parse(await fs.readFile(reservedFile(projectId), 'utf8')) as Reservation[]
    return list.filter((r) => Date.now() - r.at < RESERVATION_TTL_MS)
  } catch {
    return []
  }
}

async function writeReserved(projectId: string, list: Reservation[]): Promise<void> {
  if (list.length === 0) await fs.rm(reservedFile(projectId), { force: true })
  else await fs.writeFile(reservedFile(projectId), JSON.stringify(list))
}

/**
 * Checks the budget and reserves the estimated cost, under the project lock, so concurrent calls
 * cannot all pass the check. Reservations live in the project folder, so this holds across
 * processes too (the CLI and the web server on one project). Call the returned function once the
 * call's real usage is in the ledger (or the call failed). Throws BudgetError, or
 * PriceUnknownError when the model has no price.
 */
export async function reserveBudget(projectId: string, model: string, estimate: Usage): Promise<() => Promise<void>> {
  const held = await withProject(projectId, async (project) => {
    if (project.budgetUsd === null) return null
    const next = costUsd(model, estimate)
    if (next === null) {
      if (process.env.PANELSMITH_ALLOW_UNPRICED === '1') return null
      throw new PriceUnknownError(model)
    }
    const list = await readReserved(projectId)
    const pending = list.reduce((sum, r) => sum + r.usd, 0)
    if (wouldExceedBudget(project, pending + next)) throw new BudgetError(project.budgetUsd)
    const mine = { id: randomBytes(6).toString('hex'), usd: next, at: Date.now() }
    await writeReserved(projectId, [...list, mine])
    return mine.id
  })
  let done = false
  return async () => {
    if (held === null || done) return
    done = true
    await withProjectLock(projectId, async () => {
      await writeReserved(projectId, (await readReserved(projectId)).filter((r) => r.id !== held))
    }).catch(() => undefined) // at worst the entry expires
  }
}
