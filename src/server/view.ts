import type { Project } from '../core/types'
import { ledgerTotal } from '../providers/ledger'

/** Project plus its running cost, as the API returns it. `unknown` counts calls whose price is not in the table. */
export function view(project: Project): { project: Project; cost: { usd: number; unknown: number } } {
  return { project, cost: ledgerTotal(project.ledger) }
}
