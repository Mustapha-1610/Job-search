import type { CompanyBoard, ConnectorContext, NormalizedJob, SourceConnector } from './types'
import {
  countryFor,
  finish,
  matchesQuery,
  salaryText,
  stripHtml,
  toEmployment,
  toWorkMode
} from './util'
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
      postedAt: j.createdAt ? new Date(j.createdAt).toISOString() : null,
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

const smartrecruiters: Fetcher = async (b, ctx) => {
  const res = await ctx.fetchJson<{
    content: {
      id: string
      name: string
      releasedDate?: string
      location?: { city?: string; country?: string; remote?: boolean; hybrid?: boolean }
      typeOfEmployment?: { label?: string }
      company?: { name?: string }
    }[]
  }>(`https://api.smartrecruiters.com/v1/companies/${b.slug}/postings?limit=100`)
  return (res.content ?? []).map((j) => {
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
      postedAt: j.published_on ? new Date(j.published_on).toISOString() : null,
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
      postedAt: j.published_at
        ? new Date(
            j.published_at.replace(' ', 'T') + (j.published_at.includes('Z') ? '' : 'Z')
          ).toISOString()
        : null,
      salaryText: '',
      description: stripHtml(`${j.description ?? ''}\n${j.requirements ?? ''}`)
    }
  })
}

export const FETCHERS: Record<CompanyBoard['ats'], Fetcher> = {
  greenhouse,
  lever,
  ashby,
  smartrecruiters,
  workable,
  recruitee
}

/** One connector that searches the curated company boards for the chosen countries. */
export function companyBoardsConnector(extraBoards: () => CompanyBoard[]): SourceConnector {
  return {
    id: 'boards',
    name: 'Company hiring pages (Greenhouse, Lever, Ashby, …)',
    homepage: '',
    kind: 'ats',
    regions: 'global',
    applyMode: 'assisted',
    credit: 'company careers page',
    covers: () => true,
    async *search(q, ctx) {
      const all = [...COMPANY_BOARDS, ...extraBoards()]
      const boards = all.filter(
        (b) =>
          q.countries.length === 0 ||
          b.countries.some((c) => q.countries.includes(c)) ||
          (b.countries.includes('REMOTE') && q.workModes.includes('remote'))
      )
      const queue = [...boards]
      const results: NormalizedJob[][] = []
      const failures: string[] = []
      const worker = async (): Promise<void> => {
        for (let b = queue.shift(); b; b = queue.shift()) {
          if (ctx.signal.aborted) return
          try {
            const rows = await FETCHERS[b.ats](b, ctx)
            results.push(rows.map((r) => finish(r, 'assisted')).filter((j) => matchesQuery(j, q)))
          } catch (err) {
            failures.push(`${b.company}: ${err instanceof Error ? err.message : String(err)}`)
          }
        }
      }
      await Promise.all(Array.from({ length: 6 }, worker))
      if (failures.length)
        ctx.log(`${failures.length} company boards failed: ${failures.slice(0, 3).join('; ')}`)
      for (const batch of results) yield* batch
    }
  }
}
