import { describe, it } from 'vitest'
import { COMPANY_BOARDS, FETCHERS } from '../../src/main/connectors/boards'
import { builtInConnectors, createContext } from '../../src/main/connectors/registry'
import type { SearchQuery } from '../../src/main/connectors/types'
import { recordingFetch, saveRecordings, type Recording } from '../helpers/recorded-fetch'

/**
 * Records trimmed real answers from every source into tests/fixtures/sources.
 * Run with `JF_RECORD=1 npm run test:live` (the "Record source fixtures" workflow).
 */
const query: SearchQuery = {
  targetIds: [],
  countries: ['IT', 'FR', 'US'],
  workModes: [],
  employmentTypes: [],
  postedWithin: '30d',
  includeKeywords: [],
  excludeKeywords: [],
  keywords: ['support'],
  since: new Date(Date.now() - 30 * 86_400_000),
  titles: []
}

describe.runIf(process.env.JF_RECORD)('record source fixtures', () => {
  for (const c of builtInConnectors(() => []).filter((c) => c.id !== 'boards')) {
    it(`records ${c.id}`, { timeout: 180_000 }, async () => {
      const store: Recording[] = []
      const ctx = createContext(AbortSignal.timeout(170_000), () => {}, recordingFetch(store))
      let n = 0
      for await (const job of c.search(query, ctx)) if (job.title && ++n >= 10) break
      saveRecordings(c.id, store.slice(0, 3))
    })
  }
  for (const ats of Object.keys(FETCHERS) as (keyof typeof FETCHERS)[]) {
    it(`records a ${ats} board`, { timeout: 120_000 }, async () => {
      for (const b of COMPANY_BOARDS.filter((x) => x.ats === ats)) {
        const store: Recording[] = []
        const ctx = createContext(AbortSignal.timeout(60_000), () => {}, recordingFetch(store))
        try {
          const rows = await FETCHERS[ats](b, ctx)
          if (rows.length === 0) continue
          saveRecordings(`board-${ats}`, store)
          return
        } catch {
          // try the next company of this ATS
        }
      }
    })
  }
})
