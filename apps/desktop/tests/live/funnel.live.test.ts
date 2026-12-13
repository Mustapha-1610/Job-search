import { writeFileSync } from 'node:fs'
import { describe, it } from 'vitest'
import type { JobTarget, SearchFilters } from '@shared/types'
import { builtInConnectors, createContext } from '../../src/main/connectors/registry'
import type { NormalizedJob } from '../../src/main/connectors/types'
import { plausibleForTarget } from '../../src/main/search/keywords'
import { buildQuery } from '../../src/main/search/service'

/**
 * Diagnostic, not a pass/fail test: runs real searches through every connector
 * with the filters a user picked, then loosens one filter at a time, and counts
 * how many jobs survive. Answers "why so few results?" with numbers.
 * Run with JF_FUNNEL=1 (CI workflow "Search funnel"). Writes funnel.md.
 */

// Every scenario hits the same URLs, so responses are fetched once and reused.
const cache = new Map<string, Promise<{ status: number; body: string; type: string }>>()
const cachedFetch: typeof fetch = async (input, init) => {
  const url = String(input)
  const key = `${init?.method ?? 'GET'} ${url} ${typeof init?.body === 'string' ? init.body : ''}`
    // EURES puts a timestamp in the session id; ignore it for caching.
    .replace(/"sessionId":"[^"]*"/, '')
  if (!cache.has(key)) {
    cache.set(
      key,
      fetch(input, init).then(async (r) => ({
        status: r.status,
        body: await r.text(),
        type: r.headers.get('content-type') ?? ''
      }))
    )
  }
  const hit = await cache.get(key)!
  if (hit.status >= 400) cache.delete(key)
  return new Response(hit.body, { status: hit.status, headers: { 'content-type': hit.type } })
}

const target = (label: string, keywords: string[] = []): JobTarget => ({
  id: 1,
  label,
  keywords,
  excludeKeywords: [],
  cvId: null
})

const base: SearchFilters = {
  targetIds: [1],
  countries: ['REMOTE'],
  workModes: ['remote', 'hybrid'],
  employmentTypes: ['part_time', 'internship'],
  postedWithin: '3d',
  includeKeywords: [],
  excludeKeywords: []
}

const scenarios: { name: string; filters: SearchFilters; t?: JobTarget }[] = [
  { name: "Mustapha's search (remote, part-time + internship, 3 days)", filters: base },
  { name: 'same, any employment type', filters: { ...base, employmentTypes: [] } },
  { name: 'same, last 30 days', filters: { ...base, postedWithin: '30d' } },
  {
    name: 'same, any employment, last 30 days',
    filters: { ...base, employmentTypes: [], postedWithin: '30d' }
  },
  {
    name: 'no target keywords at all, any employment, 30 days',
    filters: { ...base, employmentTypes: [], postedWithin: '30d', targetIds: [] }
  },
  {
    name: 'Customer support agent, remote, any employment, 7 days',
    filters: { ...base, employmentTypes: [], postedWithin: '7d' },
    t: target('Customer support agent')
  },
  {
    name: 'IT + FR + BE, his filters',
    filters: { ...base, countries: ['IT', 'FR', 'BE'] }
  },
  {
    name: 'IT + FR + BE, any employment, 7 days',
    filters: { ...base, countries: ['IT', 'FR', 'BE'], employmentTypes: [], postedWithin: '7d' }
  },
  {
    name: 'IT + FR + BE, any mode/employment, 30 days',
    filters: {
      ...base,
      countries: ['IT', 'FR', 'BE'],
      workModes: [],
      employmentTypes: [],
      postedWithin: '30d'
    }
  }
]

const MAX_PER_SOURCE = 3000

describe.runIf(process.env.JF_FUNNEL)('search funnel', () => {
  it('counts jobs per source and filter', { timeout: 1_800_000 }, async () => {
    const t = target('Software engineer')
    const lines: string[] = ['# Search funnel', '', `Run: ${new Date().toISOString()}`, '']
    const samples: Record<string, NormalizedJob[]> = {}
    for (const s of scenarios) {
      const q = buildQuery(s.filters, s.filters.targetIds.length ? [s.t ?? t] : [])
      const connectors = builtInConnectors(() => []).filter((c) => c.covers(q.countries))
      lines.push(`## ${s.name}`, '', `keywords sent: ${JSON.stringify(q.keywords)}`, '')
      lines.push(
        '| source | jobs | SWE-like titles | employment types | errors |',
        '|---|---|---|---|---|'
      )
      let total = 0
      for (const c of connectors) {
        const jobs: NormalizedJob[] = []
        let error = ''
        const started = Date.now()
        try {
          const ctx = createContext(AbortSignal.timeout(600_000), () => {}, cachedFetch)
          for await (const j of c.search(q, ctx)) {
            jobs.push(j)
            if (jobs.length >= MAX_PER_SOURCE) break
          }
        } catch (err) {
          error = err instanceof Error ? err.message : String(err)
        }
        const swe = jobs.filter((j) => plausibleForTarget(t, j.title)).length
        const types: Record<string, number> = {}
        for (const j of jobs) types[j.employmentType] = (types[j.employmentType] ?? 0) + 1
        total += jobs.length
        samples[`${s.name} / ${c.id}`] = jobs.slice(0, 5)
        lines.push(
          `| ${c.id} | ${jobs.length} | ${swe} | ${JSON.stringify(types)} | ${error} (${Math.round((Date.now() - started) / 1000)} s) |`
        )
      }
      lines.push('', `**Total: ${total}**`, '')
      console.log(s.name, total)
    }
    lines.push('## Sample titles', '')
    for (const [k, js] of Object.entries(samples)) {
      if (js.length === 0) continue
      lines.push(
        `- ${k}: ${js.map((j) => `${j.title} [${j.employmentType}, ${j.postedAt?.slice(0, 10)}]`).join('; ')}`
      )
    }
    writeFileSync('funnel.md', lines.join('\n'))
    console.log(lines.join('\n'))
  })
})

/** What the sites hold, fetched more broadly than the connectors do today. */
const probes: {
  name: string
  url: string
  pick: (b: unknown) => { title: string; date?: string | number; type?: string }[]
  meta?: (b: unknown) => string
}[] = [
  ...['', '?search=software%20engineer', '?search=developer', '?category=software-dev'].map(
    (p) => ({
      name: `remotive ${p || '(all)'}`,
      url: `https://remotive.com/api/remote-jobs${p}`,
      pick: (b: unknown) =>
        (
          (b as { jobs?: { title: string; publication_date: string; job_type: string }[] }).jobs ??
          []
        ).map((j) => ({
          title: j.title,
          date: j.publication_date,
          type: j.job_type
        }))
    })
  ),
  ...[
    'api?limit=20&offset=0',
    'api/search?q=software%20engineer&sort=recent',
    'api/search?q=developer&sort=recent',
    'api/search?q=software%20engineer&sort=recent&page=2'
  ].map((p) => ({
    name: `himalayas ${p}`,
    url: `https://himalayas.app/jobs/${p}`,
    pick: (b: unknown) =>
      (
        (b as { jobs?: { title: string; pubDate: number; employmentType: string }[] }).jobs ?? []
      ).map((j) => ({
        title: j.title,
        date: j.pubDate,
        type: j.employmentType
      })),
    meta: (b: unknown) => {
      const o = b as Record<string, unknown>
      return JSON.stringify(Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'jobs')))
    }
  })),
  ...[
    '',
    '&tag=software%20engineer',
    '&tag=developer',
    '&industry=engineering',
    '&industry=dev'
  ].map((p) => ({
    name: `jobicy count=100${p}`,
    url: `https://jobicy.com/api/v2/remote-jobs?count=100${p}`,
    pick: (b: unknown) =>
      (
        (b as { jobs?: { jobTitle: string; pubDate: string; jobType?: string[] }[] }).jobs ?? []
      ).map((j) => ({
        title: j.jobTitle,
        date: j.pubDate,
        type: j.jobType?.join('/')
      }))
  })),
  {
    name: 'remoteok api',
    url: 'https://remoteok.com/api',
    pick: (b: unknown) =>
      (b as { position?: string; epoch?: number }[])
        .filter((j) => j.position)
        .map((j) => ({ title: j.position!, date: j.epoch }))
  }
]

describe.runIf(process.env.JF_FUNNEL)('what the sites hold', () => {
  it('probes feeds more broadly', { timeout: 600_000 }, async () => {
    const t = target('Software engineer')
    const lines = [
      '',
      '# Raw feeds',
      '',
      '| query | jobs | SWE-like | SWE-like, 3 days | SWE-like, part-time/intern | meta |',
      '|---|---|---|---|---|---|'
    ]
    for (const p of probes) {
      try {
        if (p.name.startsWith('remotive')) await new Promise((r) => setTimeout(r, 31_000))
        const res = await fetch(p.url, { headers: { 'user-agent': 'JobFinder/0.3 (diagnostic)' } })
        const body = (await res.json()) as unknown
        const jobs = p.pick(body)
        const swe = jobs.filter((j) => plausibleForTarget(t, j.title))
        const recent = swe.filter((j) => {
          const d =
            typeof j.date === 'number'
              ? new Date(j.date < 1e12 ? j.date * 1000 : j.date)
              : new Date(j.date ?? 0)
          return Date.now() - d.getTime() < 3 * 86_400_000
        })
        const pt = swe.filter((j) => /part|intern/i.test(j.type ?? ''))
        lines.push(
          `| ${p.name} | ${jobs.length} | ${swe.length} | ${recent.length} | ${pt.length} | ${p.meta?.(body) ?? ''} |`
        )
      } catch (err) {
        lines.push(`| ${p.name} | error: ${err instanceof Error ? err.message : err} | | | | |`)
      }
    }
    writeFileSync('funnel-raw.md', lines.join('\n'))
    console.log(lines.join('\n'))
  })
})
