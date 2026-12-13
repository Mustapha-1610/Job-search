import { describe, expect, it } from 'vitest'
import { COMPANY_BOARDS, FETCHERS } from '../../src/main/connectors/boards'
import { builtInConnectors, createContext } from '../../src/main/connectors/registry'
import type { NormalizedJob, SearchQuery } from '../../src/main/connectors/types'
import { finish } from '../../src/main/connectors/util'
import { hasFixture, replayFetch } from '../helpers/recorded-fetch'

/**
 * Replays answers recorded from the real sources (Record source fixtures
 * workflow) and checks every connector turns them into valid jobs.
 */
const query: SearchQuery = {
  targetIds: [],
  countries: ['IT', 'FR', 'US'],
  workModes: [],
  employmentTypes: [],
  postedWithin: 'any',
  includeKeywords: [],
  excludeKeywords: [],
  keywords: ['support'],
  since: null,
  titles: []
}

function checkJob(j: NormalizedJob, sourceId: string): void {
  expect(j.sourceId).toBe(sourceId)
  expect(j.sourceJobId).toBeTruthy()
  expect(j.title.trim()).not.toBe('')
  expect(j.url).toMatch(/^https:\/\//)
  expect(j.country).toMatch(/^([A-Z]{2}|REMOTE|)$/)
  expect(['remote', 'hybrid', 'onsite', 'unknown']).toContain(j.workMode)
  expect(['full_time', 'part_time', 'internship', 'contract', 'unknown']).toContain(
    j.employmentType
  )
  expect(['auto', 'assisted', 'manual']).toContain(j.applyMode)
  if (j.postedAt) expect(Number.isNaN(Date.parse(j.postedAt))).toBe(false)
  expect(j.description).not.toMatch(/<\/?(p|div|br|li)\b/i)
}

describe('connectors replay recorded answers', () => {
  for (const c of builtInConnectors(() => []).filter((c) => c.id !== 'boards')) {
    it.runIf(hasFixture(c.id))(`${c.id} yields valid jobs`, async () => {
      // National sources only answer for their own countries. Recordings keep only a few
      // items per answer, which may hold no "support" job: then replay without the keyword.
      const countries = c.regions === 'global' ? query.countries : c.regions.slice(0, 10)
      const jobs: NormalizedJob[] = []
      // Last try: any country, since feeds often leave the location out.
      const tries: Pick<SearchQuery, 'keywords' | 'countries'>[] = [
        { keywords: query.keywords, countries },
        { keywords: [], countries },
        { keywords: [], countries: [] }
      ]
      for (const t of tries) {
        const ctx = createContext(new AbortController().signal, () => {}, replayFetch(c.id))
        for await (const j of c.search({ ...query, ...t }, ctx)) jobs.push(j)
        if (jobs.length) break
      }
      expect(jobs.length).toBeGreaterThan(0)
      for (const j of jobs) checkJob(j, c.id)
    })
  }

  for (const ats of Object.keys(FETCHERS) as (keyof typeof FETCHERS)[]) {
    it.runIf(hasFixture(`board-${ats}`))(`${ats} board yields valid jobs`, async () => {
      const fetchImpl = replayFetch(`board-${ats}`)
      const ctx = createContext(new AbortController().signal, () => {}, fetchImpl)
      let rows: Awaited<ReturnType<(typeof FETCHERS)[typeof ats]>> = []
      for (const b of COMPANY_BOARDS.filter((x) => x.ats === ats)) {
        rows = await FETCHERS[ats](b, ctx).catch(() => [])
        if (rows.length) break
      }
      expect(rows.length).toBeGreaterThan(0)
      for (const r of rows) checkJob(finish(r, 'assisted'), 'boards')
    })
  }
})
