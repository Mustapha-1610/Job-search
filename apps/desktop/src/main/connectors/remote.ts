import { topTerms, type SourceConnector } from './types'
import { countryFor, finish, salaryText, stripHtml, toEmployment, isoDate } from './util'

const anyRemote = (): boolean => true

export const remotive: SourceConnector = {
  id: 'remotive',
  name: 'Remotive',
  homepage: 'https://remotive.com',
  kind: 'remote_feed',
  regions: 'global',
  applyMode: 'manual',
  credit: 'Remotive',
  covers: anyRemote,
  async *search(q, ctx) {
    // Remotive allows at most 2 requests a minute and its free feed is small, so
    // one request for the whole feed (or the target's category), filtered here.
    const cats = [...new Set(q.titles.map((t) => t.remotive).filter(Boolean))]
    const search = cats.length === 1 ? `&category=${cats[0]}` : ''
    const res = await ctx.fetchJson<{
      jobs: {
        id: number
        url: string
        title: string
        company_name: string
        job_type: string
        publication_date: string
        candidate_required_location: string
        salary: string
        description: string
      }[]
    }>(`https://remotive.com/api/remote-jobs?limit=150${search}`)
    for (const r of res.jobs ?? []) {
      if (!eligibleRestriction(r.candidate_required_location ?? '', q.countries)) continue
      const job = finish(
        {
          sourceId: 'remotive',
          sourceJobId: String(r.id),
          url: r.url,
          applyUrl: '',
          company: r.company_name,
          title: r.title,
          country: 'REMOTE',
          city: r.candidate_required_location || 'Worldwide',
          workMode: 'remote',
          employmentType: toEmployment(r.job_type),
          postedAt: isoDate(r.publication_date),
          salaryText: r.salary ?? '',
          description: stripHtml(r.description ?? '')
        },
        'manual'
      )
      if (ctx.keep(job, { ...q, countries: [...q.countries, 'REMOTE'] })) yield job
    }
  }
}

export const himalayas: SourceConnector = {
  id: 'himalayas',
  name: 'Himalayas',
  homepage: 'https://himalayas.app',
  kind: 'remote_feed',
  regions: 'global',
  applyMode: 'manual',
  credit: 'Himalayas',
  covers: anyRemote,
  async *search(q, ctx) {
    // Search answers 20 jobs a page; read pages until jobs get older than the
    // chosen window (at most 5 pages a word, 4 words).
    const terms = q.titles.length > 0 || q.keywords.length > 0 ? topTerms(q, 2, 4) : ['']
    const seen = new Set<string>()
    for (const term of terms) {
      for (let page = 1; page <= (term ? 5 : 1); page++) {
        const url = term
          ? `https://himalayas.app/jobs/api/search?q=${encodeURIComponent(term)}&sort=recent&page=${page}`
          : 'https://himalayas.app/jobs/api?limit=20'
        const res = await ctx.fetchJson<{
          jobs: {
            title: string
            companyName: string
            employmentType?: string
            minSalary?: number | null
            maxSalary?: number | null
            currency?: string | null
            locationRestrictions?: string[]
            description?: string
            excerpt?: string
            pubDate?: number
            applicationLink: string
            guid: string
          }[]
        }>(url)
        let older = 0
        for (const r of res.jobs ?? []) {
          const id = r.guid || r.applicationLink
          if (seen.has(id)) continue
          seen.add(id)
          const loc = (r.locationRestrictions ?? []).join(', ')
          const job = finish(
            {
              sourceId: 'himalayas',
              sourceJobId: r.guid || r.applicationLink,
              url: r.applicationLink,
              applyUrl: '',
              company: r.companyName,
              title: r.title,
              country: 'REMOTE',
              city: loc || 'Worldwide',
              workMode: 'remote',
              employmentType: toEmployment(r.employmentType),
              postedAt: isoDate(r.pubDate),
              salaryText: salaryText(r.minSalary, r.maxSalary, r.currency),
              description: stripHtml(r.description ?? r.excerpt ?? '')
            },
            'manual'
          )
          if (q.since && job.postedAt && new Date(job.postedAt) < q.since) older++
          if (!eligibleRestriction(loc, q.countries)) continue
          if (ctx.keep(job, { ...q, countries: [...q.countries, 'REMOTE'], keywords: [] }))
            yield job
        }
        const n = res.jobs?.length ?? 0
        if (n < 20 || older > n / 2) break
      }
    }
  }
}

/** Remote jobs often say where candidates must live; keep only those that fit the chosen countries. */
function eligibleRestriction(loc: string, countries: string[]): boolean {
  if (!loc || /worldwide|anywhere|global/i.test(loc)) return true
  if (countries.length === 0 || countries.includes('REMOTE')) return true
  const country = countryFor(null, loc, '')
  if (!country)
    return /europe|emea|eu\b/i.test(loc) ? countries.some((c) => c !== 'US' && c !== 'CA') : true
  return countries.includes(country)
}

export const jobicy: SourceConnector = {
  id: 'jobicy',
  name: 'Jobicy',
  homepage: 'https://jobicy.com',
  kind: 'remote_feed',
  regions: 'global',
  applyMode: 'manual',
  credit: 'Jobicy',
  covers: anyRemote,
  async *search(q, ctx) {
    // Jobicy answers at most 100 jobs per request: ask its developer category
    // for tech targets and the target's main words as tags.
    const tech = q.titles.some((t) => ['software', 'data', 'it'].includes(t.family ?? ''))
    const requests = [
      ...(tech ? ['&industry=dev'] : []),
      ...topTerms(q, 1, 2).map((t) => `&tag=${encodeURIComponent(t)}`)
    ]
    if (requests.length === 0) requests.push('')
    const seen = new Set<number>()
    for (const params of requests) {
      const res = await ctx.fetchJson<{
        jobs: {
          id: number
          url: string
          jobTitle: string
          companyName: string
          jobType?: string[]
          jobGeo?: string
          jobDescription?: string
          jobExcerpt?: string
          pubDate?: string
          annualSalaryMin?: number
          annualSalaryMax?: number
          salaryCurrency?: string
        }[]
      }>(`https://jobicy.com/api/v2/remote-jobs?count=100${params}`)
      for (const r of res.jobs ?? []) {
        if (seen.has(r.id)) continue
        seen.add(r.id)
        if (!eligibleRestriction(r.jobGeo ?? '', q.countries)) continue
        const job = finish(
          {
            sourceId: 'jobicy',
            sourceJobId: String(r.id),
            url: r.url,
            applyUrl: '',
            company: r.companyName,
            title: r.jobTitle,
            country: 'REMOTE',
            city: r.jobGeo ?? 'Anywhere',
            workMode: 'remote',
            employmentType: toEmployment(r.jobType?.[0]),
            postedAt: isoDate(r.pubDate),
            salaryText: salaryText(r.annualSalaryMin, r.annualSalaryMax, r.salaryCurrency),
            description: stripHtml(r.jobDescription ?? r.jobExcerpt ?? '')
          },
          'manual'
        )
        if (ctx.keep(job, { ...q, countries: [...q.countries, 'REMOTE'] })) yield job
      }
    }
  }
}

export const remoteok: SourceConnector = {
  id: 'remoteok',
  name: 'Remote OK',
  homepage: 'https://remoteok.com',
  kind: 'remote_feed',
  regions: 'global',
  applyMode: 'manual',
  credit: 'Remote OK',
  covers: anyRemote,
  async *search(q, ctx) {
    const rows = await ctx.fetchJson<
      {
        id?: string
        legal?: string
        epoch?: number
        company?: string
        position?: string
        tags?: string[]
        description?: string
        location?: string
        salary_min?: number
        salary_max?: number
        url?: string
        apply_url?: string
      }[]
    >('https://remoteok.com/api')
    for (const r of rows) {
      if (!r.id || !r.position) continue // first row is the legal notice
      if (!eligibleRestriction(r.location ?? '', q.countries)) continue
      const job = finish(
        {
          sourceId: 'remoteok',
          sourceJobId: r.id,
          url: r.url ?? `https://remoteok.com/remote-jobs/${r.id}`,
          applyUrl: r.apply_url ?? '',
          company: r.company ?? '',
          title: r.position,
          country: 'REMOTE',
          city: r.location || 'Worldwide',
          workMode: 'remote',
          employmentType: 'unknown',
          postedAt: isoDate(r.epoch),
          salaryText: salaryText(r.salary_min, r.salary_max, 'USD'),
          description: stripHtml(r.description ?? '')
        },
        'manual'
      )
      if (ctx.keep(job, { ...q, countries: [...q.countries, 'REMOTE'] })) yield job
    }
  }
}
