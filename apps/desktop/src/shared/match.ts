import { languageCode } from './languages'
import type { AdFacts, Job, SearchFilters } from './types'

/** How a job stands against the filters of a search. */
export type FilterIssue =
  'workMode' | 'employment' | 'apprenticeship' | 'language' | 'experience' | 'notOpen' | 'closed'

export interface FilterVerdict {
  /** match = every filter confirmed; unclear = something isn't stated; mismatch = a filter fails. */
  verdict: 'match' | 'unclear' | 'mismatch'
  issues: FilterIssue[]
}

/** Work-study contracts that need enrolment at a local school; not the same as an internship. */
export const APPRENTICESHIP =
  /\b(alternan(ce|t|te)|apprenti(e|s|ssage)?|apprenticeship|apprentice|contrat de professionnalisation|ausbildung|duales studium|apprendistato)\b/i

type JobPart = Pick<Job, 'title' | 'workMode' | 'employmentType'>

/**
 * Compares a job with the search filters, using what the model read in the ad
 * when there is any (sources often leave the work mode or the contract empty).
 */
export function checkFilters(
  job: JobPart,
  facts: AdFacts | null | undefined,
  filters: Partial<SearchFilters>
): FilterVerdict {
  const failed: FilterIssue[] = []
  const unclear: FilterIssue[] = []

  const modes = filters.workModes ?? []
  if (modes.length > 0) {
    const mode = facts && facts.workMode !== 'unknown' ? facts.workMode : job.workMode
    if (mode === 'unknown') unclear.push('workMode')
    else if (!modes.includes(mode)) failed.push('workMode')
  }

  const types = filters.employmentTypes ?? []
  if (types.length > 0) {
    const contract =
      facts && facts.contract !== 'unknown'
        ? facts.contract
        : APPRENTICESHIP.test(job.title) && !/\b(stage|intern(ship)?)\b/i.test(job.title)
          ? 'apprenticeship'
          : job.employmentType
    if (contract === 'unknown') unclear.push('employment')
    else if (contract === 'apprenticeship') failed.push('apprenticeship')
    else if (!types.includes(contract)) failed.push('employment')
  }

  if (facts) {
    const wanted = filters.languages ?? []
    if (wanted.length > 0 && facts.languages.some((l) => !wanted.includes(languageCode(l) ?? l)))
      failed.push('language')
    if (
      filters.maxExperience !== undefined &&
      filters.maxExperience !== null &&
      facts.minYears !== null &&
      facts.minYears > filters.maxExperience
    )
      failed.push('experience')
    if (facts.openToMe === 'no') failed.push('notOpen')
    else if (facts.openToMe === 'unclear') unclear.push('notOpen')
    if (facts.closed) failed.push('closed')
  }

  if (failed.length > 0) return { verdict: 'mismatch', issues: failed }
  if (unclear.length > 0) return { verdict: 'unclear', issues: unclear }
  return { verdict: 'match', issues: [] }
}
