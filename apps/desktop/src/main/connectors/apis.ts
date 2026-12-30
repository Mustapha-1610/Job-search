import { XMLParser } from 'fast-xml-parser'
import { coversRegions, relevantFor } from './feed'
import { topTerms, type NormalizedJob, type SearchQuery, type SourceConnector } from './types'
import {
  countryFor,
  finish,
  isoDate,
  salaryText,
  stripHtml,
  remoteOnly,
  toEmployment,
  toWorkMode
} from './util'

/**
 * Job boards with a public JSON (or XML) interface that needs no key. Each was
 * probed from CI (scripts/scout); terms are in docs/sources/<id>.md.
 */

const anywhere = (): boolean => true
const remoteQuery = (q: SearchQuery): SearchQuery => ({
  ...q,
  countries: [...q.countries, 'REMOTE']
})

/** Search words for sources that take a query: the targets' main words, else nothing. */
const words = (q: SearchQuery, per = 1, max = 3, lang?: string): string[] =>
  q.keywords.length > 0 ? topTerms(q, per, max, lang) : ['']

// ── Remote boards ────────────────────────────────────────────────────

export const workingNomads: SourceConnector = {
  id: 'workingnomads',
  name: 'Working Nomads',
  homepage: 'https://www.workingnomads.com',
  kind: 'remote_feed',
  regions: 'global',
  applyMode: 'manual',
  credit: 'Working Nomads',
  covers: anywhere,
  async *search(q, ctx) {
    const rows = await ctx.fetchJson<
      {
        url: string
        title: string
        description?: string
        company_name?: string
        category_name?: string
        tags?: string
        location?: string
        pub_date?: string
      }[]
    >('https://www.workingnomads.com/api/exposed_jobs/')
    for (const r of rows) {
      const job = finish(
        {
          sourceId: 'workingnomads',
          sourceJobId: r.url,
          url: r.url,
          applyUrl: '',
          company: r.company_name ?? '',
          title: r.title,
          country: 'REMOTE',
          city: r.location || 'Anywhere',
          workMode: 'remote',
          employmentType: 'unknown',
          postedAt: isoDate(r.pub_date),
          salaryText: '',
          description: stripHtml(r.description ?? '')
        },
        'manual'
      )
      if (ctx.keep(job, remoteQuery(q))) yield job
    }
  }
}

export const fourDayWeek: SourceConnector = {
  id: 'fourdayweek',
  name: '4 Day Week',
  homepage: 'https://4dayweek.io',
  kind: 'remote_feed',
  regions: 'global',
  applyMode: 'manual',
  credit: '4dayweek.io',
  covers: anywhere,
  async *search(q, ctx) {
    const days = q.since ? Math.ceil((Date.now() - q.since.getTime()) / 86_400_000) : null
    const seen = new Set<string>()
    for (const term of words(q, 1, 3)) {
      const params = new URLSearchParams({ limit: '100', sort: 'date' })
      if (term) params.set('q', term)
      if (days) params.set('posted_after', String(Math.min(365, days)))
      if (q.workModes.length === 1) params.set('work_arrangement', q.workModes[0]!)
      const res = await ctx.fetchJson<{
        data: {
          id: string
          title: string
          description?: string
          url: string
          contract_type?: string
          work_arrangement?: string
          locations?: { city?: string; country?: string; work_arrangement?: string }[]
          salary_min?: number
          salary_max?: number
          salary_currency?: string
          salary_period?: string
          posted_at?: string
          company?: { name?: string }
        }[]
      }>(`https://4dayweek.io/api/v2/jobs?${params}`)
      for (const r of res.data ?? []) {
        if (seen.has(r.id)) continue
        seen.add(r.id)
        const loc = r.locations?.[0]
        const workMode = toWorkMode(r.work_arrangement ?? '')
        const where = [loc?.city, loc?.country].filter(Boolean).join(', ')
        const job = finish(
          {
            sourceId: 'fourdayweek',
            sourceJobId: r.id,
            url: r.url,
            applyUrl: '',
            company: r.company?.name ?? '',
            title: r.title,
            country:
              countryFor(null, loc?.country ?? '', workMode) ||
              (workMode === 'remote' ? 'REMOTE' : ''),
            city: where || (workMode === 'remote' ? 'Remote' : ''),
            workMode,
            employmentType: toEmployment(r.contract_type),
            postedAt: isoDate(r.posted_at),
            // Salaries come in cents.
            salaryText: salaryText(
              r.salary_min ? Math.round(r.salary_min / 100) : null,
              r.salary_max ? Math.round(r.salary_max / 100) : null,
              r.salary_currency,
              r.salary_period ?? 'year'
            ),
            description: (r.description ?? '').replace(/\*\*/g, '')
          },
          'manual'
        )
        if (ctx.keep(job, { ...remoteQuery(q), keywords: term ? [] : q.keywords })) yield job
      }
    }
  }
}

/** Remotar: Brazilian board of remote jobs (most open to Brazil, some worldwide). */
export const remotar: SourceConnector = {
  id: 'remotar',
  name: 'Remotar (Brazil, remote)',
  homepage: 'https://remotar.com.br',
  kind: 'remote_feed',
  regions: ['BR', 'REMOTE'],
  applyMode: 'manual',
  credit: 'Remotar',
  covers: coversRegions(['BR', 'REMOTE']),
  async *search(q, ctx) {
    for (let page = 1; page <= 4; page++) {
      const res = await ctx.fetchJson<{
        data: {
          id: number
          title: string
          subtitle?: string
          description?: string
          type?: string
          city?: string | null
          state?: string | null
          externalLink?: string | null
          createdAt?: string
          company?: { name?: string }
          jobTags?: { tag?: { name?: string } }[]
        }[]
        meta?: { last_page?: number }
      }>(`https://api.remotar.com.br/jobs?page=${page}`)
      let older = 0
      for (const r of res.data ?? []) {
        const tags = (r.jobTags ?? []).map((t) => t.tag?.name ?? '').join(' ')
        const workMode = r.type === 'remote' ? 'remote' : toWorkMode(r.type ?? '')
        const international = /internacional/i.test(tags)
        const job = finish(
          {
            sourceId: 'remotar',
            sourceJobId: String(r.id),
            url: `https://remotar.com.br/job/${r.id}`,
            applyUrl: r.externalLink ?? '',
            company: r.company?.name ?? '',
            title: r.title,
            country: international && workMode === 'remote' ? 'REMOTE' : 'BR',
            city:
              [r.city, r.state].filter(Boolean).join(', ') ||
              (workMode === 'remote' ? 'Remote' : ''),
            workMode,
            employmentType: /freelanc|pj\b/i.test(tags) ? 'contract' : toEmployment(tags),
            postedAt: isoDate(r.createdAt),
            salaryText: '',
            description: stripHtml(`${r.subtitle ?? ''}\n${r.description ?? ''}`)
          },
          'manual'
        )
        if (q.since && job.postedAt && new Date(job.postedAt) < q.since) older++
        if (ctx.keep(job, remoteQuery(q))) yield job
      }
      if (older > (res.data?.length ?? 0) / 2 || page >= (res.meta?.last_page ?? 1)) break
    }
  }
}

// ── Germany, Spain, France, Belgium, Brazil, LatAm ───────────────────

export const arbeitnow: SourceConnector = {
  id: 'arbeitnow',
  name: 'Arbeitnow (Germany & EU)',
  homepage: 'https://www.arbeitnow.com',
  kind: 'job_board',
  regions: ['DE', 'AT', 'CH', 'NL', 'REMOTE'],
  applyMode: 'manual',
  credit: 'Arbeitnow',
  covers: coversRegions(['DE', 'AT', 'CH', 'NL', 'REMOTE']),
  async *search(q, ctx) {
    for (let page = 1; page <= 2; page++) {
      const res = await ctx.fetchJson<{
        data: {
          slug: string
          company_name: string
          title: string
          description?: string
          remote?: boolean
          url: string
          tags?: string[]
          job_types?: string[]
          location?: string
          created_at?: number
        }[]
      }>(`https://www.arbeitnow.com/api/job-board-api?page=${page}`)
      let older = 0
      for (const r of res.data ?? []) {
        const workMode = r.remote ? 'remote' : toWorkMode(r.location ?? '')
        const job = finish(
          {
            sourceId: 'arbeitnow',
            sourceJobId: r.slug,
            url: r.url,
            applyUrl: '',
            company: r.company_name,
            title: r.title,
            country: countryFor(null, r.location ?? '', workMode) || 'DE',
            city: r.location ?? '',
            workMode,
            employmentType: toEmployment((r.job_types ?? []).join(' ')),
            postedAt: isoDate(r.created_at),
            salaryText: '',
            description: stripHtml(r.description ?? '')
          },
          'manual'
        )
        if (q.since && job.postedAt && new Date(job.postedAt) < q.since) older++
        if (ctx.keep(job, q)) yield job
      }
      if (older > 100) break
    }
  }
}

/** DevITjobs family: one IT job board per country, each with a public XML job feed. */
const DEVIT_SITES: { id: string; host: string; country: string; name: string }[] = [
  { id: 'germantechjobs', host: 'germantechjobs.de', country: 'DE', name: 'GermanTechJobs' },
  { id: 'swissdevjobs', host: 'swissdevjobs.ch', country: 'CH', name: 'SwissDevJobs' },
  { id: 'devitjobs-uk', host: 'devitjobs.uk', country: 'GB', name: 'DevITjobs UK' },
  { id: 'devitjobs-us', host: 'devitjobs.us', country: 'US', name: 'DevITjobs US' },
  { id: 'devitjobs-nl', host: 'devitjobs.nl', country: 'NL', name: 'DevITjobs NL' },
  { id: 'devitjobs-fr', host: 'devitjobs.fr', country: 'FR', name: 'DevITjobs France' }
]

const xml = new XMLParser({ ignoreAttributes: true, parseTagValue: false, trimValues: true })

function devitConnector(site: (typeof DEVIT_SITES)[number]): SourceConnector {
  return {
    id: site.id,
    name: site.name,
    homepage: `https://${site.host}`,
    kind: 'job_board',
    regions: [site.country],
    tags: ['tech'],
    applyMode: 'manual',
    credit: site.name,
    covers: coversRegions([site.country]),
    relevant: relevantFor(['software', 'data', 'it', 'product', 'design']),
    async *search(q, ctx) {
      const doc = xml.parse(await ctx.fetchText(`https://${site.host}/job_feed.xml`)) as {
        jobs?: { job?: DevitJob | DevitJob[] }
        source?: { job?: DevitJob | DevitJob[] }
      }
      const raw = doc.jobs?.job ?? doc.source?.job ?? []
      for (const r of Array.isArray(raw) ? raw : [raw]) {
        const title = r.title ?? r.name ?? ''
        const link = r.url ?? r.link ?? ''
        if (!title || !link) continue
        const workMode = toWorkMode(`${r.remote ?? ''} ${r.workplace ?? ''} ${title}`)
        const job = finish(
          {
            sourceId: site.id,
            sourceJobId: r.id ?? link,
            url: link,
            applyUrl: '',
            company: r.company ?? r['company-name'] ?? '',
            title,
            country: countryFor(null, r.country ?? '', workMode) || site.country,
            city: r.city ?? r.location ?? '',
            workMode,
            employmentType: toEmployment(r.jobtype ?? r.job_type ?? r['employment-type'] ?? ''),
            postedAt: isoDate(r.pubdate ?? r.date ?? r.date_posted),
            salaryText: r.salary ?? '',
            description: stripHtml(r.description ?? '')
          },
          'manual'
        )
        if (ctx.keep(job, q)) yield job
      }
    }
  }
}

interface DevitJob {
  id?: string
  title?: string
  name?: string
  url?: string
  link?: string
  company?: string
  'company-name'?: string
  country?: string
  city?: string
  location?: string
  salary?: string
  description?: string
  jobtype?: string
  job_type?: string
  'employment-type'?: string
  remote?: string
  workplace?: string
  pubdate?: string
  date?: string
  date_posted?: string
}

export const devitConnectors = (): SourceConnector[] => DEVIT_SITES.map(devitConnector)

export const manfred: SourceConnector = {
  id: 'manfred',
  name: 'Manfred (Spain, tech)',
  homepage: 'https://www.getmanfred.com',
  kind: 'job_board',
  regions: ['ES'],
  tags: ['tech'],
  applyMode: 'manual',
  credit: 'Manfred',
  covers: coversRegions(['ES']),
  relevant: relevantFor(['software', 'data', 'it', 'product', 'design']),
  async *search(q, ctx) {
    const rows = await ctx.fetchJson<
      {
        id: number
        position: string
        slug: string
        status?: string
        salaryFrom?: number
        salaryTo?: number
        currency?: string
        remotePercentage?: number
        locations?: string[]
        updatedAt?: string
        isFreelance?: boolean
        company?: { name?: string }
        highlights?: string[]
      }[]
    >('https://www.getmanfred.com/api/v2/public/offers?lang=EN&onlyActive=true')
    for (const r of rows) {
      const loc = (r.locations ?? []).join('; ')
      const workMode =
        (r.remotePercentage ?? 0) >= 100
          ? 'remote'
          : (r.remotePercentage ?? 0) > 0
            ? 'hybrid'
            : 'onsite'
      const job = finish(
        {
          sourceId: 'manfred',
          sourceJobId: String(r.id),
          url: `https://www.getmanfred.com/en/job-offers/${r.id}/${r.slug}`,
          applyUrl: '',
          company: r.company?.name ?? '',
          title: r.position.trim(),
          country: countryFor(null, loc, workMode) || 'ES',
          city: loc,
          workMode,
          employmentType: r.isFreelance ? 'contract' : 'full_time',
          postedAt: isoDate(r.updatedAt),
          salaryText: salaryText(r.salaryFrom, r.salaryTo, r.currency === '€' ? 'EUR' : r.currency),
          description: (r.highlights ?? []).join(' · ')
        },
        'manual'
      )
      if (ctx.keep(job, q)) yield job
    }
  }
}

export const freeWork: SourceConnector = {
  id: 'freework',
  name: 'Free-Work (France, IT)',
  homepage: 'https://www.free-work.com',
  kind: 'job_board',
  regions: ['FR', 'BE', 'CH', 'LU'],
  tags: ['tech'],
  applyMode: 'manual',
  credit: 'Free-Work',
  covers: coversRegions(['FR', 'BE', 'CH', 'LU']),
  relevant: relevantFor(['software', 'data', 'it', 'support', 'product']),
  async *search(q, ctx) {
    const countries = ['FR', 'BE', 'CH', 'LU'].filter((c) => q.countries.includes(c))
    const seen = new Set<number>()
    for (const term of words(q, 1, 3, 'fr')) {
      const params = new URLSearchParams({
        page: '1',
        itemsPerPage: '30'
      })
      if (term) params.set('searchKeywords', term)
      if (countries.length === 1) params.set('locations', `${countries[0]!.toLowerCase()}~~~`)
      // Free-Work's own filter: "full" = fully remote (checked 2026-12-13).
      if (remoteOnly(q)) params.set('remoteMode', 'full')
      const res = await ctx.fetchJson<{
        'hydra:member': {
          id: number
          title: string
          slug: string
          description?: string
          candidateProfile?: string
          minAnnualSalary?: number | null
          maxAnnualSalary?: number | null
          currency?: string
          remoteMode?: string
          contracts?: string[]
          publishedAt?: string
          location?: { label?: string; countryCode?: string; shortLabel?: string }
          company?: { name?: string }
          job?: { slug?: string }
        }[]
      }>(`https://www.free-work.com/api/job_postings?${params}`)
      for (const r of res['hydra:member'] ?? []) {
        if (seen.has(r.id)) continue
        seen.add(r.id)
        const workMode =
          r.remoteMode === 'full' ? 'remote' : r.remoteMode === 'partial' ? 'hybrid' : 'unknown'
        const contracts = (r.contracts ?? []).join(' ')
        const job = finish(
          {
            sourceId: 'freework',
            sourceJobId: String(r.id),
            url: `https://www.free-work.com/fr/tech-it/${r.job?.slug ?? 'emploi'}/job-mission/${r.slug}`,
            applyUrl: '',
            company: r.company?.name ?? '',
            title: r.title,
            country: countryFor(r.location?.countryCode, r.location?.label ?? '', workMode) || 'FR',
            city: r.location?.shortLabel ?? '',
            workMode,
            employmentType: /intern/.test(contracts)
              ? 'internship'
              : /permanent|fixed-term/.test(contracts)
                ? 'full_time'
                : /contractor|freelance/.test(contracts)
                  ? 'contract'
                  : 'unknown',
            postedAt: isoDate(r.publishedAt),
            salaryText: salaryText(r.minAnnualSalary, r.maxAnnualSalary, r.currency),
            description: stripHtml(`${r.description ?? ''}\n${r.candidateProfile ?? ''}`)
          },
          'manual'
        )
        if (ctx.keep(job, { ...q, keywords: term ? [] : q.keywords })) yield job
      }
    }
  }
}

/** Le Forem (Wallonia, Belgium): all public job offers as open data on ODWB. */
export const forem: SourceConnector = {
  id: 'forem',
  name: 'Le Forem (Belgium, Wallonia)',
  homepage: 'https://www.leforem.be',
  kind: 'public_service',
  regions: ['BE'],
  tags: ['public_sector'],
  applyMode: 'manual',
  credit: 'Le Forem (open data)',
  covers: coversRegions(['BE']),
  async *search(q, ctx) {
    const seen = new Set<string>()
    for (const term of words(q, 2, 4, 'fr')) {
      const params = new URLSearchParams({ limit: '100', order_by: 'datedebutdiffusion desc' })
      const where: string[] = []
      if (term) where.push(`search("${term.replace(/"/g, '')}")`)
      if (q.since) where.push(`datedebutdiffusion >= date'${q.since.toISOString().slice(0, 10)}'`)
      if (where.length) params.set('where', where.join(' and '))
      const res = await ctx.fetchJson<{
        results: {
          numerooffreforem: string
          titreoffre: string
          lieuxtravaillocalite?: string[] | null
          lieuxtravailregion?: string[] | null
          typecontrat?: string
          nomemployeur?: string
          regimetravail?: string
          secteurs?: string[]
          url: string
          datedebutdiffusion?: string
          metier?: string
          langues?: string[]
        }[]
      }>(
        `https://www.odwb.be/api/explore/v2.1/catalog/datasets/offres-d-emploi-forem/records?${params}`
      )
      for (const r of res.results ?? []) {
        if (seen.has(r.numerooffreforem)) continue
        seen.add(r.numerooffreforem)
        const contract = `${r.typecontrat ?? ''} ${r.regimetravail ?? ''}`
        const job = finish(
          {
            sourceId: 'forem',
            sourceJobId: r.numerooffreforem,
            url: r.url,
            applyUrl: '',
            company: r.nomemployeur ?? '',
            title: r.titreoffre,
            country: 'BE',
            city: (r.lieuxtravaillocalite ?? r.lieuxtravailregion ?? [])
              .filter((x) => x !== 'Belgique')
              .join(', '),
            workMode: 'unknown',
            employmentType: /stage/i.test(contract)
              ? 'internship'
              : /temps partiel/i.test(contract)
                ? 'part_time'
                : /intérim|durée déterminée/i.test(contract)
                  ? 'contract'
                  : /temps plein/i.test(contract)
                    ? 'full_time'
                    : 'unknown',
            postedAt: isoDate(r.datedebutdiffusion),
            salaryText: '',
            description: [
              r.metier,
              r.typecontrat,
              r.regimetravail,
              (r.secteurs ?? []).join(', '),
              r.langues?.length ? `Langues : ${r.langues.join(', ')}` : ''
            ]
              .filter(Boolean)
              .join(' · ')
          },
          'manual'
        )
        if (ctx.keep(job, { ...q, keywords: term ? [] : q.keywords })) yield job
      }
    }
  }
}

export const getOnBoard: SourceConnector = {
  id: 'getonbrd',
  name: 'Get on Board (Latin America, tech)',
  homepage: 'https://www.getonbrd.com',
  kind: 'job_board',
  regions: ['CL', 'MX', 'CO', 'AR', 'BR', 'REMOTE'],
  tags: ['tech'],
  applyMode: 'manual',
  credit: 'Get on Board',
  covers: coversRegions(['CL', 'MX', 'CO', 'AR', 'BR', 'PE', 'REMOTE']),
  async *search(q, ctx) {
    const seen = new Set<string>()
    for (const term of words(q, 1, 3)) {
      // Get on Board's own filter: remote=true keeps fully remote jobs (checked 2026-12-13).
      const remote = remoteOnly(q) ? '&remote=true' : ''
      const url = term
        ? `https://www.getonbrd.com/api/v0/search/jobs?query=${encodeURIComponent(term)}&per_page=100&expand=["company"]${remote}`
        : `https://www.getonbrd.com/api/v0/categories/programming/jobs?per_page=100&expand=["company"]${remote}`
      const res = await ctx.fetchJson<{
        data: {
          id: string
          attributes: {
            title: string
            description?: string
            functions?: string
            desirable?: string
            remote?: boolean
            remote_modality?: string
            countries?: string[]
            min_salary?: number | null
            max_salary?: number | null
            published_at?: number
            modality?: { data?: { id?: number } }
            company?: { data?: { attributes?: { name?: string } } }
          }
          links?: { public_url?: string }
        }[]
      }>(url)
      for (const r of res.data ?? []) {
        if (seen.has(r.id)) continue
        seen.add(r.id)
        const a = r.attributes
        const where = (a.countries ?? []).join(', ')
        // remote_modality: fully_remote, remote_local (remote within the country), hybrid, no_remote.
        const workMode =
          a.remote_modality === 'hybrid'
            ? 'hybrid'
            : a.remote_modality === 'no_remote'
              ? 'onsite'
              : a.remote || a.remote_modality?.includes('remote')
                ? 'remote'
                : 'onsite'
        const country = countryFor(null, where, workMode)
        // Modality ids: 1 full time, 2 part time, 3 freelance, 4 internship.
        const modality = a.modality?.data?.id
        const job = finish(
          {
            sourceId: 'getonbrd',
            sourceJobId: r.id,
            url: r.links?.public_url ?? `https://www.getonbrd.com/jobs/${r.id}`,
            applyUrl: '',
            company: a.company?.data?.attributes?.name ?? '',
            title: a.title,
            country: country || (workMode === 'remote' ? 'REMOTE' : ''),
            city: where,
            workMode,
            employmentType:
              modality === 4
                ? 'internship'
                : modality === 2
                  ? 'part_time'
                  : modality === 3
                    ? 'contract'
                    : modality === 1
                      ? 'full_time'
                      : 'unknown',
            postedAt: isoDate(a.published_at),
            salaryText: salaryText(a.min_salary, a.max_salary, 'USD', 'month'),
            description: stripHtml(
              `${a.functions ?? ''}\n${a.description ?? ''}\n${a.desirable ?? ''}`
            )
          },
          'manual'
        )
        if (ctx.keep(job, { ...remoteQuery(q), keywords: term ? [] : q.keywords })) yield job
      }
    }
  }
}

export const trampos: SourceConnector = {
  id: 'trampos',
  name: 'Trampos (Brazil)',
  homepage: 'https://trampos.co',
  kind: 'job_board',
  regions: ['BR'],
  applyMode: 'manual',
  credit: 'Trampos',
  covers: coversRegions(['BR']),
  async *search(q, ctx) {
    for (let page = 1; page <= 4; page++) {
      const res = await ctx.fetchJson<{
        opportunities: {
          id: number
          name: string
          type_name?: string
          category_name?: string
          state?: string
          city?: string
          hybrid?: boolean
          home_office?: boolean
          salary?: string
          published_at?: string
          apply_url?: string
          company?: { name?: string }
          custom_company_name?: string | null
        }[]
        pagination?: { total_pages?: number }
      }>(`https://trampos.co/api/v2/opportunities?page=${page}`)
      for (const r of res.opportunities ?? []) {
        const workMode = r.home_office ? 'remote' : r.hybrid ? 'hybrid' : 'onsite'
        const job = finish(
          {
            sourceId: 'trampos',
            sourceJobId: String(r.id),
            url: `https://trampos.co/oportunidades/${r.id}`,
            applyUrl: r.apply_url ?? '',
            company: r.custom_company_name || r.company?.name || '',
            title: r.name,
            country: 'BR',
            city: [r.city, r.state].filter(Boolean).join(', '),
            workMode,
            employmentType: /est[áa]gio/i.test(r.type_name ?? '')
              ? 'internship'
              : /freela/i.test(r.type_name ?? '')
                ? 'contract'
                : 'unknown',
            postedAt: isoDate(r.published_at),
            salaryText: r.salary ?? '',
            description: [r.category_name, r.type_name].filter(Boolean).join(' · ')
          },
          'manual'
        )
        if (ctx.keep(job, q)) yield job
      }
      if (page >= (res.pagination?.total_pages ?? 1)) break
    }
  }
}

// ── UK and US public sector ──────────────────────────────────────────

export const nhsJobs: SourceConnector = {
  id: 'nhsjobs',
  name: 'NHS Jobs (UK)',
  homepage: 'https://www.jobs.nhs.uk',
  kind: 'public_service',
  regions: ['GB'],
  tags: ['public_sector'],
  applyMode: 'manual',
  credit: 'NHS Jobs',
  covers: coversRegions(['GB']),
  async *search(q, ctx) {
    const seen = new Set<string>()
    for (const term of words(q, 2, 4)) {
      if (!term) continue
      for (let page = 1; page <= 2; page++) {
        const doc = xml.parse(
          await ctx.fetchText(
            `https://www.jobs.nhs.uk/api/v1/search_xml?keyword=${encodeURIComponent(term)}&page=${page}`
          )
        ) as { nhsJobs?: { vacancyDetails?: NhsVacancy | NhsVacancy[] } }
        const raw = doc.nhsJobs?.vacancyDetails ?? []
        const rows = Array.isArray(raw) ? raw : [raw]
        for (const r of rows) {
          if (!r.id || seen.has(String(r.id))) continue
          seen.add(String(r.id))
          const loc = [r.locations?.location ?? []].flat().join('; ')
          const job = finish(
            {
              sourceId: 'nhsjobs',
              sourceJobId: String(r.id),
              url: r.url ?? `https://www.jobs.nhs.uk/candidate/jobadvert/${r.reference}`,
              applyUrl: '',
              company: r.employer ?? 'NHS',
              title: String(r.title ?? '').trim(),
              country: 'GB',
              city: loc,
              workMode: 'unknown',
              employmentType: toEmployment(r.type),
              postedAt: isoDate(r.postDate),
              salaryText: r.salary ?? '',
              description: stripHtml(r.description ?? '')
            },
            'manual'
          )
          if (ctx.keep(job, { ...q, keywords: [] })) yield job
        }
        if (rows.length < 10) break
      }
    }
  }
}

interface NhsVacancy {
  id?: string
  reference?: string
  title?: string
  description?: string
  employer?: string
  type?: string
  salary?: string
  postDate?: string
  url?: string
  locations?: { location?: string | string[] }
}

export const nycJobs: SourceConnector = {
  id: 'nycjobs',
  name: 'NYC Jobs (City of New York)',
  homepage: 'https://cityjobs.nyc.gov',
  kind: 'public_service',
  regions: ['US'],
  tags: ['public_sector'],
  applyMode: 'manual',
  credit: 'NYC Open Data',
  covers: coversRegions(['US']),
  async *search(q, ctx) {
    const params = new URLSearchParams({ $limit: '500', $order: 'posting_date DESC' })
    const where = ["posting_type='External'"]
    if (q.since) where.push(`posting_date >= '${q.since.toISOString().slice(0, 19)}'`)
    params.set('$where', where.join(' AND '))
    const rows = await ctx.fetchJson<
      {
        job_id: string
        agency?: string
        business_title: string
        job_category?: string
        full_time_part_time_indicator?: string
        career_level?: string
        salary_range_from?: string
        salary_range_to?: string
        salary_frequency?: string
        work_location?: string
        job_description?: string
        minimum_qual_requirements?: string
        preferred_skills?: string
        posting_date?: string
      }[]
    >(`https://data.cityofnewyork.us/resource/kpav-sd4t.json?${params}`)
    const seen = new Set<string>()
    for (const r of rows) {
      if (seen.has(r.job_id)) continue
      seen.add(r.job_id)
      const job = finish(
        {
          sourceId: 'nycjobs',
          sourceJobId: r.job_id,
          url: `https://cityjobs.nyc.gov/job/${r.job_id}`,
          applyUrl: '',
          company: r.agency
            ? `NYC ${r.agency.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())}`
            : 'City of New York',
          title: r.business_title,
          country: 'US',
          city: `New York${r.work_location ? ` (${r.work_location})` : ''}`,
          workMode: 'onsite',
          employmentType: /intern/i.test(r.career_level ?? '')
            ? 'internship'
            : r.full_time_part_time_indicator === 'P'
              ? 'part_time'
              : r.full_time_part_time_indicator === 'F'
                ? 'full_time'
                : 'unknown',
          postedAt: isoDate(r.posting_date),
          salaryText: salaryText(
            Number(r.salary_range_from) || null,
            Number(r.salary_range_to) || null,
            'USD',
            (r.salary_frequency ?? 'Annual').toLowerCase() === 'hourly' ? 'hour' : 'year'
          ),
          description: [r.job_description, r.minimum_qual_requirements, r.preferred_skills]
            .filter(Boolean)
            .join('\n\n')
        },
        'manual'
      )
      if (ctx.keep(job, q)) yield job
    }
  }
}

// ── Tech: Hacker News "Who is hiring?" ───────────────────────────────

export const hackerNews: SourceConnector = {
  id: 'hnhiring',
  name: 'Hacker News: Who is hiring?',
  homepage: 'https://news.ycombinator.com/submitted?id=whoishiring',
  kind: 'job_board',
  regions: 'global',
  tags: ['tech', 'startups'],
  applyMode: 'manual',
  credit: 'Hacker News',
  covers: anywhere,
  relevant: relevantFor(['software', 'data', 'it', 'product', 'design', 'support']),
  async *search(q, ctx) {
    const stories = await ctx.fetchJson<{
      hits: { objectID: string; title: string; created_at: string }[]
    }>('https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&hitsPerPage=6')
    const story = stories.hits.find((h) => /who is hiring/i.test(h.title))
    if (!story) return
    const seen = new Set<string>()
    for (const term of words(q, 1, 3)) {
      const params = new URLSearchParams({
        tags: `comment,story_${story.objectID}`,
        hitsPerPage: '300'
      })
      if (term) params.set('query', term)
      const res = await ctx.fetchJson<{
        hits: { objectID: string; comment_text?: string; parent_id?: number; created_at?: string }[]
      }>(`https://hn.algolia.com/api/v1/search?${params}`)
      for (const h of res.hits ?? []) {
        // Only top-level comments are job posts; replies are discussion.
        if (String(h.parent_id) !== story.objectID || seen.has(h.objectID)) continue
        seen.add(h.objectID)
        const text = stripHtml((h.comment_text ?? '').replace(/<p>/g, '\n'))
        const head = text.split('\n')[0] ?? ''
        const parts = head
          .split('|')
          .map((s) => s.trim())
          .filter(Boolean)
        if (parts.length < 2) continue
        const company = parts[0]!.replace(/\(.*?\)/g, '').trim()
        const role =
          parts.find(
            (p, i) =>
              i > 0 &&
              /engineer|developer|designer|manager|scientist|analyst|support|intern|lead|architect|specialist|sre|devops|product|recruit|success|sales|marketing/i.test(
                p
              )
          ) ?? parts[1]!
        const where =
          parts.find(
            (p, i) =>
              i > 0 &&
              p !== role &&
              /remote|onsite|on-site|hybrid|[A-Z][a-z]+,|\b(US|UK|EU|NYC|SF)\b/.test(p)
          ) ?? ''
        const workMode = /remote/i.test(head)
          ? 'remote'
          : /hybrid/i.test(head)
            ? 'hybrid'
            : /onsite|on-site/i.test(head)
              ? 'onsite'
              : 'unknown'
        const job = finish(
          {
            sourceId: 'hnhiring',
            sourceJobId: h.objectID,
            url: `https://news.ycombinator.com/item?id=${h.objectID}`,
            applyUrl: '',
            company,
            title: role.slice(0, 140),
            country: countryFor(null, where, workMode) || (workMode === 'remote' ? 'REMOTE' : ''),
            city: where.slice(0, 120),
            workMode,
            employmentType: /intern/i.test(head)
              ? 'internship'
              : /part[- ]time/i.test(head)
                ? 'part_time'
                : /contract/i.test(head)
                  ? 'contract'
                  : 'unknown',
            postedAt: isoDate(h.created_at),
            salaryText: (head.match(/[$€£]\s?\d[\d,.kK]*\s?(?:-|–|to)\s?[$€£]?\s?\d[\d,.kK]*/) ?? [
              ''
            ])[0],
            description: text.slice(0, 8000)
          },
          'manual'
        )
        if (ctx.keep(job, { ...remoteQuery(q), keywords: term ? [] : q.keywords })) yield job
      }
    }
  }
}

// ── Norway: NAV job vacancy feed ─────────────────────────────────────

export const navNorway: SourceConnector = {
  id: 'nav',
  name: 'NAV Arbeidsplassen (Norway)',
  homepage: 'https://arbeidsplassen.nav.no',
  kind: 'public_service',
  regions: ['NO'],
  tags: ['public_sector'],
  applyMode: 'manual',
  credit: 'NAV',
  covers: coversRegions(['NO']),
  async *search(q, ctx) {
    const tokenText = await ctx.fetchText('https://pam-stilling-feed.nav.no/api/publicToken')
    const token = tokenText.match(/ey[\w-]+\.[\w-]+\.[\w-]+/)?.[0]
    if (!token) throw new Error('NAV did not hand out its public feed token')
    const since = q.since ?? new Date(Date.now() - 14 * 86_400_000)
    const headers: Record<string, string> = {
      authorization: `Bearer ${token}`,
      'if-modified-since': since.toUTCString()
    }
    let url: string | null = 'https://pam-stilling-feed.nav.no/api/v1/feed'
    type NavPage = {
      next_url?: string | null
      items?: {
        id: string
        url?: string
        title?: string
        date_modified?: string
        _feed_entry?: {
          uuid?: string
          status?: string
          businessName?: string
          municipal?: string
          sistEndret?: string
        }
      }[]
    }
    for (let page = 0; url && page < 10; page++) {
      const res: NavPage | null = await ctx
        .fetchJson<NavPage>(url, { headers })
        .catch((err: unknown) => {
          // A later page failing ends the run with the jobs found so far.
          if (page === 0) throw err
          ctx.log(`nav: stopped paging (${err instanceof Error ? err.message : String(err)})`)
          return null
        })
      if (!res) break
      for (const it of res.items ?? []) {
        const e = it._feed_entry ?? {}
        if (e.status && e.status !== 'ACTIVE') continue
        const uuid = e.uuid ?? it.id
        const job = finish(
          {
            sourceId: 'nav',
            sourceJobId: uuid,
            url: `https://arbeidsplassen.nav.no/stillinger/stilling/${uuid}`,
            applyUrl: '',
            company: e.businessName ?? '',
            title: it.title ?? '',
            country: 'NO',
            city: e.municipal ?? '',
            workMode: 'unknown',
            employmentType: 'unknown',
            postedAt: isoDate(it.date_modified ?? e.sistEndret),
            salaryText: '',
            description: ''
          },
          'manual'
        )
        if (job.title && ctx.keep(job, q)) yield job
      }
      url = res.next_url
        ? new URL(res.next_url, 'https://pam-stilling-feed.nav.no').toString()
        : null
    }
  }
}

// ── Internships and graduate roles (US, Canada, UK) ───────────────────

interface SimplifyListing {
  company_name: string
  id: string
  title: string
  active: boolean
  is_visible?: boolean
  date_posted?: number
  url: string
  locations?: string[]
  terms?: string[]
  category?: string
  sponsorship?: string
}

const simplifyCache = new Map<string, { at: number; rows: SimplifyListing[] }>()

function simplifyConnector(opts: {
  id: string
  name: string
  repos: () => string[]
  kind: 'internship' | 'graduate'
}): SourceConnector {
  const regions = ['US', 'CA', 'GB', 'REMOTE']
  return {
    id: opts.id,
    name: opts.name,
    homepage: `https://github.com/${opts.repos()[0]}`,
    kind: 'job_board',
    regions,
    tags: [opts.kind === 'internship' ? 'internships' : 'graduates', 'tech'],
    applyMode: 'manual',
    credit: 'Simplify',
    covers: coversRegions(regions),
    relevant: (q) =>
      relevantFor(['software', 'data', 'it', 'product', 'design', 'finance', 'marketing'])(q) &&
      (q.employmentTypes.length === 0 ||
        q.employmentTypes.includes(opts.kind === 'internship' ? 'internship' : 'full_time')),
    async *search(q, ctx) {
      const read = async (repo: string): Promise<SimplifyListing[]> => {
        const url = `https://raw.githubusercontent.com/${repo}/dev/.github/scripts/listings.json`
        const cached = simplifyCache.get(url)
        if (cached && Date.now() - cached.at < 3 * 3_600_000) return cached.rows
        const rows = await ctx.fetchJson<SimplifyListing[]>(url)
        simplifyCache.set(url, { at: Date.now(), rows })
        return rows
      }
      // The new season's list appears during the summer; until then last year's is current.
      let rows: SimplifyListing[] | null = null
      for (const repo of opts.repos()) {
        try {
          rows = await read(repo)
          break
        } catch (err) {
          if (ctx.signal.aborted || repo === opts.repos().at(-1)) throw err
        }
      }
      for (const r of rows ?? []) {
        if (!r.active || r.is_visible === false) continue
        const loc = (r.locations ?? []).join('; ')
        const workMode = /remote/i.test(loc) ? 'remote' : 'onsite'
        const job = finish(
          {
            sourceId: opts.id,
            sourceJobId: r.id,
            url: r.url,
            applyUrl: r.url,
            company: r.company_name,
            title: r.title,
            country: countryFor(null, loc.replace(/\bUK\b/, 'United Kingdom'), workMode) || 'US',
            city: loc,
            workMode,
            employmentType: opts.kind === 'internship' ? 'internship' : 'full_time',
            postedAt: isoDate(r.date_posted),
            salaryText: '',
            description: [
              r.category,
              r.terms?.join(', '),
              r.sponsorship && r.sponsorship !== 'Other' ? `Sponsorship: ${r.sponsorship}` : ''
            ]
              .filter(Boolean)
              .join(' · ')
          },
          'manual'
        )
        if (ctx.keep(job, q)) yield job
      }
    }
  }
}

/** Internship lists to try, newest season first ("Summer 2027" runs from mid-2026 to mid-2027). */
export function simplifySeasons(now: Date): string[] {
  const year = now.getUTCFullYear() + (now.getUTCMonth() >= 6 ? 1 : 0)
  return [year, year - 1].map((y) => `SimplifyJobs/Summer${y}-Internships`)
}

export const simplifyInternships = simplifyConnector({
  id: 'simplify-internships',
  name: 'Simplify internship list (US, Canada, UK)',
  repos: () => simplifySeasons(new Date()),
  kind: 'internship'
})

export const simplifyNewGrad = simplifyConnector({
  id: 'simplify-newgrad',
  name: 'Simplify new-grad list (US, Canada, UK)',
  repos: () => ['SimplifyJobs/New-Grad-Positions'],
  kind: 'graduate'
})

export const apiConnectors = (): SourceConnector[] => [
  workingNomads,
  fourDayWeek,
  remotar,
  arbeitnow,
  ...devitConnectors(),
  manfred,
  freeWork,
  forem,
  getOnBoard,
  trampos,
  nhsJobs,
  nycJobs,
  hackerNews,
  navNorway,
  simplifyInternships,
  simplifyNewGrad
]

export type { NormalizedJob }
