import type { CompanyBoard, ConnectorContext, NormalizedJob, SourceConnector } from './types'
import {
  countryFor,
  finish,
  salaryText,
  stripHtml,
  toEmployment,
  toWorkMode,
  isoDate
} from './util'
import { XMLParser } from 'fast-xml-parser'
import { parseFeed } from './feed'
import companies from '../../../data/companies.json'

export const COMPANY_BOARDS = companies as CompanyBoard[]

type Fetcher = (
  b: CompanyBoard,
  ctx: ConnectorContext
) => Promise<Omit<NormalizedJob, 'atsType' | 'applyMode'>[]>

const greenhouse: Fetcher = async (b, ctx) => {
  const res = await ctx.fetchJson<{
    jobs: {
      id: number
      title: string
      updated_at?: string
      first_published?: string
      location?: { name?: string }
      absolute_url: string
      content?: string
      company_name?: string
    }[]
  }>(`https://boards-api.greenhouse.io/v1/boards/${b.slug}/jobs?content=true`)
  return (res.jobs ?? []).map((j) => {
    const loc = j.location?.name ?? ''
    const workMode = toWorkMode(loc)
    return {
      sourceId: 'boards',
      sourceJobId: `gh:${b.slug}:${j.id}`,
      url: j.absolute_url,
      applyUrl: j.absolute_url,
      company: j.company_name || b.company,
      title: j.title,
      country: countryFor(null, loc, workMode),
      city: loc,
      workMode,
      employmentType: toEmployment(j.title),
      postedAt: j.first_published ?? j.updated_at ?? null,
      salaryText: '',
      description: stripHtml(j.content ?? '')
    }
  })
}

const lever: Fetcher = async (b, ctx) => {
  const rows = await ctx.fetchJson<
    {
      id: string
      text: string
      hostedUrl: string
      applyUrl: string
      createdAt?: number
      country?: string
      workplaceType?: string
      categories?: { location?: string; commitment?: string }
      descriptionPlain?: string
      lists?: { text: string; content: string }[]
      salaryRange?: { min?: number; max?: number; currency?: string; interval?: string }
    }[]
  >(`https://api.lever.co/v0/postings/${b.slug}?mode=json`)
  return rows.map((j) => {
    const loc = j.categories?.location ?? ''
    const workMode = toWorkMode(j.workplaceType ?? loc)
    const lists = (j.lists ?? []).map((l) => `${l.text}\n${stripHtml(l.content)}`).join('\n\n')
    return {
      sourceId: 'boards',
      sourceJobId: `lever:${b.slug}:${j.id}`,
      url: j.hostedUrl,
      applyUrl: j.applyUrl || `${j.hostedUrl}/apply`,
      company: b.company,
      title: j.text,
      country: countryFor(j.country, loc, workMode),
      city: loc,
      workMode,
      employmentType: toEmployment(j.categories?.commitment),
      postedAt: isoDate(j.createdAt),
      salaryText: salaryText(
        j.salaryRange?.min,
        j.salaryRange?.max,
        j.salaryRange?.currency,
        j.salaryRange?.interval ?? 'year'
      ),
      description: `${j.descriptionPlain ?? ''}\n\n${lists}`.trim()
    }
  })
}

const ashby: Fetcher = async (b, ctx) => {
  const res = await ctx.fetchJson<{
    jobs: {
      id: string
      title: string
      location?: string
      isRemote?: boolean
      workplaceType?: string
      employmentType?: string
      publishedAt?: string
      jobUrl: string
      applyUrl?: string
      descriptionPlain?: string
      address?: { postalAddress?: { addressCountry?: string } }
      compensation?: { compensationTierSummary?: string }
    }[]
  }>(`https://api.ashbyhq.com/posting-api/job-board/${b.slug}?includeCompensation=true`)
  return (res.jobs ?? []).map((j) => {
    const loc = j.location ?? ''
    const workMode = toWorkMode(j.workplaceType ?? loc, j.isRemote)
    return {
      sourceId: 'boards',
      sourceJobId: `ashby:${b.slug}:${j.id}`,
      url: j.jobUrl,
      applyUrl: j.applyUrl ?? j.jobUrl,
      company: b.company,
      title: j.title,
      country: countryFor(
        null,
        `${loc} ${j.address?.postalAddress?.addressCountry ?? ''}`,
        workMode
      ),
      city: loc,
      workMode,
      employmentType: toEmployment(j.employmentType),
      postedAt: j.publishedAt ?? null,
      salaryText: j.compensation?.compensationTierSummary ?? '',
      description: j.descriptionPlain ?? ''
    }
  })
}

/** Large employers list hundreds of ads; the first pages hold the newest. */
const SR_MAX = 400

const smartrecruiters: Fetcher = async (b, ctx) => {
  type Page = {
    totalFound?: number
    content?: {
      id: string
      name: string
      releasedDate?: string
      location?: { city?: string; country?: string; remote?: boolean; hybrid?: boolean }
      typeOfEmployment?: { label?: string }
      company?: { name?: string }
    }[]
  }
  const rows: NonNullable<Page['content']> = []
  for (let offset = 0; offset < SR_MAX; offset += 100) {
    const page = await ctx.fetchJson<Page>(
      `https://api.smartrecruiters.com/v1/companies/${b.slug}/postings?limit=100&offset=${offset}`
    )
    rows.push(...(page.content ?? []))
    if (rows.length >= (page.totalFound ?? 0)) break
  }
  return rows.map((j) => {
    const workMode = j.location?.remote ? 'remote' : j.location?.hybrid ? 'hybrid' : 'onsite'
    const url = `https://jobs.smartrecruiters.com/${b.slug}/${j.id}`
    return {
      sourceId: 'boards',
      sourceJobId: `sr:${b.slug}:${j.id}`,
      url,
      applyUrl: url,
      company: j.company?.name ?? b.company,
      title: j.name,
      country: countryFor(j.location?.country, j.location?.city ?? '', workMode),
      city: j.location?.city ?? '',
      workMode,
      employmentType: toEmployment(j.typeOfEmployment?.label),
      postedAt: j.releasedDate ?? null,
      salaryText: '',
      description: ''
    }
  })
}

const workable: Fetcher = async (b, ctx) => {
  const res = await ctx.fetchJson<{
    name?: string
    jobs: {
      title: string
      shortcode: string
      employment_type?: string
      telecommuting?: boolean
      url: string
      application_url?: string
      published_on?: string
      country?: string
      city?: string
      description?: string
      locations?: { countryCode?: string; city?: string }[]
    }[]
  }>(`https://apply.workable.com/api/v1/widget/accounts/${b.slug}?details=true`)
  return (res.jobs ?? []).map((j) => {
    const workMode = j.telecommuting ? 'remote' : 'unknown'
    const code = j.locations?.[0]?.countryCode
    return {
      sourceId: 'boards',
      sourceJobId: `workable:${b.slug}:${j.shortcode}`,
      url: j.url,
      applyUrl: j.application_url ?? j.url,
      company: res.name ?? b.company,
      title: j.title,
      country: countryFor(code, `${j.city ?? ''} ${j.country ?? ''}`, workMode),
      city: j.city ?? '',
      workMode,
      employmentType: toEmployment(j.employment_type),
      postedAt: isoDate(j.published_on),
      salaryText: '',
      description: stripHtml(j.description ?? '')
    }
  })
}

const recruitee: Fetcher = async (b, ctx) => {
  const res = await ctx.fetchJson<{
    offers: {
      id: number
      title: string
      description?: string
      requirements?: string
      city?: string
      country_code?: string
      remote?: boolean
      hybrid?: boolean
      employment_type_code?: string
      careers_url: string
      careers_apply_url?: string
      published_at?: string
      company_name?: string
    }[]
  }>(`https://${b.slug}.recruitee.com/api/offers/`)
  return (res.offers ?? []).map((j) => {
    const workMode = j.remote ? 'remote' : j.hybrid ? 'hybrid' : 'onsite'
    return {
      sourceId: 'boards',
      sourceJobId: `recruitee:${b.slug}:${j.id}`,
      url: j.careers_url,
      applyUrl: j.careers_apply_url ?? j.careers_url,
      company: j.company_name ?? b.company,
      title: j.title,
      country: countryFor(j.country_code, j.city ?? '', workMode),
      city: j.city ?? '',
      workMode,
      employmentType: toEmployment(j.employment_type_code),
      postedAt: isoDate(j.published_at),
      salaryText: '',
      description: stripHtml(`${j.description ?? ''}\n${j.requirements ?? ''}`)
    }
  })
}

const personioXml = new XMLParser({ ignoreAttributes: true, parseTagValue: false })

/** Personio: public XML feed of a company's open positions. */
const personio: Fetcher = async (b, ctx) => {
  const xml = await ctx.fetchText(`https://${b.slug}.jobs.personio.de/xml?language=en`)
  const doc = personioXml.parse(xml) as {
    'workzag-jobs'?: { position?: PersonioPosition | PersonioPosition[] }
  }
  const raw = doc['workzag-jobs']?.position ?? []
  const rows = Array.isArray(raw) ? raw : [raw]
  return rows.map((j) => {
    const offices = [j.office, ...[j.additionalOffices?.office ?? []].flat()].filter(
      (x): x is string => typeof x === 'string' && !!x
    )
    const loc = offices.join(', ')
    const descs = [j.jobDescriptions?.jobDescription ?? []].flat()
    const description = descs
      .map((d) => `${d.name ?? ''}\n${stripHtml(String(d.value ?? ''))}`)
      .join('\n\n')
    const workMode = toWorkMode(`${loc} ${j.name}`)
    const url = `https://${b.slug}.jobs.personio.de/job/${j.id}`
    return {
      sourceId: 'boards',
      sourceJobId: `personio:${b.slug}:${j.id}`,
      url,
      applyUrl: url,
      company: j.subcompany || b.company,
      title: String(j.name ?? ''),
      country: countryFor(null, loc, workMode) || (b.countries.length === 1 ? b.countries[0]! : ''),
      city: loc,
      workMode,
      employmentType: toEmployment(`${j.employmentType ?? ''} ${j.schedule ?? ''}`),
      postedAt: isoDate(j.createdAt),
      salaryText: '',
      description
    }
  })
}

interface PersonioPosition {
  id: string
  subcompany?: string
  office?: string
  additionalOffices?: { office?: string | string[] }
  name?: string
  employmentType?: string
  schedule?: string
  createdAt?: string
  jobDescriptions?: {
    jobDescription?: { name?: string; value?: string } | { name?: string; value?: string }[]
  }
}

/** Teamtailor: every career site publishes /jobs.rss with locations and remote status. */
const teamtailor: Fetcher = async (b, ctx) => {
  const items = parseFeed(await ctx.fetchText(`https://${b.slug}.teamtailor.com/jobs.rss`))
  return items.map((it) => {
    const loc = it.fields['tt:locations'] ?? it.fields.location ?? ''
    const remote = it.fields.remoteStatus ?? it.fields['tt:remoteStatus'] ?? ''
    const workMode = /fully|remote/i.test(remote)
      ? 'remote'
      : /hybrid/i.test(remote)
        ? 'hybrid'
        : toWorkMode(loc)
    return {
      sourceId: 'boards',
      sourceJobId: `teamtailor:${b.slug}:${it.guid || it.link}`,
      url: it.link,
      applyUrl: it.link,
      company: b.company,
      title: it.title,
      country: countryFor(null, loc, workMode) || (b.countries.length === 1 ? b.countries[0]! : ''),
      city: loc,
      workMode,
      employmentType: toEmployment(it.title),
      postedAt: it.published,
      salaryText: '',
      description: stripHtml(it.description)
    }
  })
}

export const FETCHERS: Record<CompanyBoard['ats'], Fetcher> = {
  greenhouse,
  lever,
  ashby,
  smartrecruiters,
  workable,
  recruitee,
  personio,
  teamtailor
}

/** At most this many company boards are read per search. */
export const MAX_BOARDS_PER_SEARCH = 1000
const BOARD_WORKERS = 16

/**
 * Boards to read for a search: those hiring in the chosen countries. The
 * countries take turns, each with its busiest boards first, so choosing France
 * and the US doesn't fill the list with American companies.
 */
export function pickBoards(
  all: CompanyBoard[],
  q: { countries: string[]; workModes: string[] }
): CompanyBoard[] {
  if (q.countries.length === 0) return all.slice(0, MAX_BOARDS_PER_SEARCH)
  const places = [
    ...new Set([...q.countries, ...(q.workModes.includes('remote') ? ['REMOTE'] : [])])
  ]
  const lines = places.map((c) =>
    all
      .filter((b) => b.countries.includes(c))
      .sort((a, b) => (b.counts?.[c] ?? 1) - (a.counts?.[c] ?? 1))
  )
  const picked = new Set<CompanyBoard>()
  const longest = Math.max(0, ...lines.map((l) => l.length))
  for (let i = 0; i < longest; i++)
    for (const line of lines) {
      if (line[i]) picked.add(line[i]!)
      if (picked.size >= MAX_BOARDS_PER_SEARCH) return [...picked]
    }
  return [...picked]
}

/** One connector that searches the curated company boards for the chosen countries. */
export function companyBoardsConnector(extraBoards: () => CompanyBoard[]): SourceConnector {
  return {
    id: 'boards',
    name: 'Company hiring pages (Greenhouse, Lever, Ashby, Personio, Teamtailor, …)',
    homepage: '',
    kind: 'ats',
    regions: 'global',
    applyMode: 'assisted',
    credit: 'company careers page',
    covers: () => true,
    async *search(q, ctx) {
      const all = [...COMPANY_BOARDS, ...extraBoards()]
      const boards = pickBoards(all, q)
      ctx.log(`Reading ${boards.length} company hiring pages`)
      const queue = [...boards]
      const results: NormalizedJob[][] = []
      const failures: string[] = []
      let wake: (() => void) | null = null
      const notify = (): void => {
        wake?.()
        wake = null
      }
      const worker = async (): Promise<void> => {
        for (let b = queue.shift(); b; b = queue.shift()) {
          if (ctx.signal.aborted) return
          try {
            const rows = await FETCHERS[b.ats](b, ctx)
            results.push(rows.map((r) => finish(r, 'assisted')).filter((j) => ctx.keep(j, q)))
          } catch (err) {
            failures.push(`${b.company}: ${err instanceof Error ? err.message : String(err)}`)
          }
          notify()
        }
      }
      let running = true
      const allDone = Promise.all(Array.from({ length: BOARD_WORKERS }, worker)).then(() => {
        running = false
        notify()
      })
      // Hand jobs over as each board answers, so results appear while the rest load.
      while (running || results.length) {
        const batch = results.shift()
        if (batch) {
          yield* batch
          continue
        }
        await new Promise<void>((r) => (wake = r))
      }
      await allDone
      if (failures.length)
        ctx.log(`${failures.length} company boards failed: ${failures.slice(0, 3).join('; ')}`)
    },
    /** SmartRecruiters lists ads without their text; this reads one ad's text. */
    async details(sourceJobId, ctx) {
      const [ats, slug, id] = sourceJobId.split(':')
      if (ats !== 'sr' || !slug || !id) return null
      const ad = await ctx.fetchJson<{
        jobAd?: { sections?: Record<string, { title?: string; text?: string } | undefined> }
      }>(`https://api.smartrecruiters.com/v1/companies/${slug}/postings/${id}`)
      const s = ad.jobAd?.sections ?? {}
      return (
        ['jobDescription', 'qualifications', 'additionalInformation']
          .map((k) => stripHtml(s[k]?.text ?? ''))
          .filter(Boolean)
          .join('\n\n') || null
      )
    }
  }
}
