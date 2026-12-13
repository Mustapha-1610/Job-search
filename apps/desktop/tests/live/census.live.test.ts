import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FETCHERS, COMPANY_BOARDS } from '../../src/main/connectors/boards'
import { createContext } from '../../src/main/connectors/registry'
import type { CompanyBoard } from '../../src/main/connectors/types'

/**
 * Board census: reads every known company hiring page (the curated list plus
 * data/board-candidates.json plus companies found through SmartRecruiters'
 * public job search), keeps those that answer with open jobs, and records
 * where each one hires. Writes data/companies.json, which searches use to pick
 * the boards worth reading for the chosen countries.
 * Run with `JF_CENSUS=1 npm run test:live -- census` (the "Board census" workflow).
 */
const DATA = join(__dirname, '../../data')
const ctx = () => createContext(AbortSignal.timeout(45_000), () => {})

async function discoverSmartRecruiters(): Promise<CompanyBoard[]> {
  const words = [
    'developer',
    'engineer',
    'support',
    'customer',
    'intern',
    'data',
    'designer',
    'marketing',
    'sales',
    'analyst',
    'stage',
    'praktikum',
    'tirocinio',
    'sviluppatore',
    'développeur'
  ]
  const found = new Map<string, CompanyBoard>()
  for (const w of words) {
    for (let offset = 0; offset < 1000; offset += 100) {
      try {
        const res = await ctx().fetchJson<{
          content: { company?: { identifier?: string; name?: string } }[]
        }>(
          `https://jobs.smartrecruiters.com/sr-jobs/search?keyword=${encodeURIComponent(w)}&limit=100&offset=${offset}`
        )
        for (const r of res.content ?? []) {
          const id = r.company?.identifier
          if (id && !found.has(id.toLowerCase()))
            found.set(id.toLowerCase(), {
              company: r.company?.name ?? id,
              ats: 'smartrecruiters',
              slug: id,
              countries: [],
              sectors: []
            })
        }
        if ((res.content ?? []).length < 100) break
      } catch {
        break
      }
    }
  }
  return [...found.values()]
}

describe.runIf(process.env.JF_CENSUS)('board census', () => {
  it('records where every known company board hires', { timeout: 3_000_000 }, async () => {
    const candidates = JSON.parse(
      readFileSync(join(DATA, 'board-candidates.json'), 'utf8')
    ) as Pick<CompanyBoard, 'company' | 'ats' | 'slug'>[]
    const discovered = await discoverSmartRecruiters()
    console.log(`SmartRecruiters search found ${discovered.length} companies`)
    const all = new Map<string, CompanyBoard>()
    for (const b of [
      ...COMPANY_BOARDS,
      ...candidates.map((c) => ({ ...c, countries: [], sectors: [] })),
      ...discovered
    ]) {
      const key = `${b.ats}:${b.slug.toLowerCase()}`
      if (!all.has(key)) all.set(key, b as CompanyBoard)
    }
    const queue = [...all.values()]
    const kept: CompanyBoard[] = []
    let failed = 0
    let empty = 0
    const worker = async (): Promise<void> => {
      for (let b = queue.shift(); b; b = queue.shift()) {
        try {
          const rows = await FETCHERS[b.ats](b, ctx())
          if (rows.length === 0) {
            empty++
            continue
          }
          const counts: Record<string, number> = {}
          for (const r of rows) {
            const c = r.workMode === 'remote' ? 'REMOTE' : r.country
            if (c) counts[c] = (counts[c] ?? 0) + 1
            if (r.workMode === 'remote' && r.country && r.country !== 'REMOTE')
              counts[r.country] = (counts[r.country] ?? 0) + 1
          }
          const countries = Object.entries(counts)
            .sort((a, b) => b[1] - a[1])
            .map(([c]) => c)
          if (countries.length === 0) {
            empty++
            continue
          }
          kept.push({
            company: b.company.replace(/\s+/g, ' ').trim(),
            ats: b.ats,
            slug: b.slug,
            countries,
            sectors: b.sectors ?? [],
            counts
          })
        } catch {
          failed++
        }
      }
    }
    await Promise.all(Array.from({ length: 24 }, worker))
    kept.sort((a, b) => a.company.localeCompare(b.company) || a.ats.localeCompare(b.ats))
    const text = '[\n' + kept.map((b) => '  ' + JSON.stringify(b)).join(',\n') + '\n]\n'
    writeFileSync(join(DATA, 'companies.json'), text)
    const per: Record<string, number> = {}
    for (const b of kept) for (const c of b.countries) per[c] = (per[c] ?? 0) + 1
    console.log(
      `census: ${all.size} boards checked, ${kept.length} kept, ${empty} empty, ${failed} failed`
    )
    console.log('boards per country', JSON.stringify(per))
    expect(kept.length).toBeGreaterThan(COMPANY_BOARDS.length / 2)
  })
})
