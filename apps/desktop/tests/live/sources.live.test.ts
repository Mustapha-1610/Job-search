import { writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { COMPANY_BOARDS, FETCHERS } from '../../src/main/connectors/boards'
import { builtInConnectors, createContext } from '../../src/main/connectors/registry'
import type { SearchQuery } from '../../src/main/connectors/types'

/**
 * Live checks against the real job sources, with no keys configured.
 * Run with `npm run test:live` (CI runs it on a schedule and on demand).
 * Spec Phase 4: a live smoke run returns jobs for IT, FR, BE and US.
 */
const query = (countries: string[]): SearchQuery => ({
  targetIds: [],
  countries,
  workModes: [],
  employmentTypes: [],
  postedWithin: '30d',
  includeKeywords: [],
  excludeKeywords: [],
  keywords: ['support', 'developer', 'engineer', 'customer'],
  since: new Date(Date.now() - 30 * 86_400_000),
  titles: []
})

const ctx = () => createContext(AbortSignal.timeout(240_000), (m) => console.log(m))

describe.skipIf(process.env.JF_RECORD)('live sources', () => {
  for (const country of [
    'IT',
    'FR',
    'BE',
    'US',
    'DE',
    'SE',
    'GB',
    'ES',
    'PL',
    'NL',
    'PT',
    'CH',
    'NO',
    'CA',
    'BR'
  ]) {
    it(`returns jobs for ${country} without keys`, { timeout: 300_000 }, async () => {
      const counts: Record<string, number> = {}
      for (const c of builtInConnectors(() => []).filter((c) => c.covers([country]))) {
        counts[c.id] = 0
        try {
          for await (const job of c.search(query([country]), ctx())) {
            expect(job.title).toBeTruthy()
            if (++counts[c.id]! >= 25) break
          }
        } catch (err) {
          console.warn(`${c.id} failed for ${country}:`, err instanceof Error ? err.message : err)
        }
      }
      console.log(country, counts)
      expect(Object.values(counts).reduce((a, b) => a + b, 0)).toBeGreaterThan(0)
    })
  }

  it('reports curated company boards that no longer answer', { timeout: 600_000 }, async () => {
    const bad: { company: string; ats: string; slug: string; error: string }[] = []
    let next = 0
    const worker = async (): Promise<void> => {
      while (next < COMPANY_BOARDS.length) {
        const b = COMPANY_BOARDS[next++]!
        try {
          await FETCHERS[b.ats](b, ctx())
        } catch (err) {
          bad.push({
            company: b.company,
            ats: b.ats,
            slug: b.slug,
            error: err instanceof Error ? err.message : String(err)
          })
        }
      }
    }
    await Promise.all(Array.from({ length: 24 }, worker))
    writeFileSync('live-bad-boards.json', JSON.stringify(bad, null, 2))
    console.log(
      `${COMPANY_BOARDS.length - bad.length}/${COMPANY_BOARDS.length} boards answer`,
      bad.slice(0, 50)
    )
    expect(bad.length).toBeLessThan(COMPANY_BOARDS.length)
  })
})
