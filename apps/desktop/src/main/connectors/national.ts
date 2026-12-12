import type { SourceConnector } from './types'
import { finish, isoDate, matchesQuery, stripHtml, toEmployment } from './util'

/**
 * Germany: Bundesagentur für Arbeit Jobsuche. Public interface used by the
 * agency's own site and app; the client id `jobboerse-jobsuche` is the same
 * fixed value for everyone (not a personal key). See docs/sources/ba-jobsuche.md.
 */
const BA_BASE = 'https://rest.arbeitsagentur.de/jobboerse/jobsuche-service'
/** The agency moves its search path between versions; try the current ones in order. */
const BA_PATHS = ['/pc/v4/app/jobs', '/pc/v6/jobs', '/pc/v4/jobs']
const BA_HEADERS = { 'X-API-Key': 'jobboerse-jobsuche', Accept: 'application/json' }

interface BaJob {
  refnr?: string
  referenznummer?: string
  titel?: string
  beruf?: string
  arbeitgeber?: string
  arbeitsort?: { ort?: string; region?: string; land?: string }
  aktuelleVeroeffentlichungsdatum?: string
  eintrittsdatum?: string
  externeUrl?: string
}

export const baJobsuche: SourceConnector = {
  id: 'ba',
  name: 'Bundesagentur für Arbeit (Germany)',
  homepage: 'https://www.arbeitsagentur.de/jobsuche/',
  kind: 'public_service',
  regions: ['DE'],
  applyMode: 'manual',
  credit: 'Bundesagentur für Arbeit',
  covers: (countries) => countries.includes('DE'),
  async *search(q, ctx) {
    const days = q.since
      ? Math.min(100, Math.ceil((Date.now() - q.since.getTime()) / 86_400_000))
      : null
    const hours = [
      ...(q.employmentTypes.includes('full_time') ? ['vz'] : []),
      ...(q.employmentTypes.includes('part_time') ? ['tz'] : []),
      ...(q.workModes.includes('remote') ? ['ho'] : [])
    ]
    const internshipOnly = q.employmentTypes.length === 1 && q.employmentTypes[0] === 'internship'
    const keywords = q.keywords.length > 0 ? q.keywords.slice(0, 4) : ['']
    for (const was of keywords) {
      const params = new URLSearchParams({ page: '1', size: '50', pav: 'false' })
      if (was) params.set('was', was)
      if (days !== null) params.set('veroeffentlichtseit', String(days))
      if (hours.length) params.set('arbeitszeit', hours.join(';'))
      params.set('angebotsart', internshipOnly ? '34' : '1')
      let res: { stellenangebote?: BaJob[] } | null = null
      let lastError: unknown = null
      for (const path of BA_PATHS) {
        try {
          res = await ctx.fetchJson<{ stellenangebote?: BaJob[] }>(`${BA_BASE}${path}?${params}`, {
            headers: BA_HEADERS
          })
          break
        } catch (err) {
          lastError = err
        }
      }
      if (!res) throw lastError
      for (const j of res.stellenangebote ?? []) {
        const refnr = j.refnr ?? j.referenznummer
        if (!refnr) continue
        const title = j.titel || j.beruf || ''
        const job = finish(
          {
            sourceId: 'ba',
            sourceJobId: refnr,
            url: `https://www.arbeitsagentur.de/jobsuche/jobdetail/${encodeURIComponent(refnr)}`,
            applyUrl: j.externeUrl ?? '',
            company: j.arbeitgeber ?? '',
            title,
            country: 'DE',
            city: j.arbeitsort?.ort ?? '',
            workMode: hours.includes('ho') ? 'remote' : 'unknown',
            employmentType: internshipOnly
              ? 'internship'
              : toEmployment(hours.length === 1 ? (hours[0] === 'tz' ? 'part' : 'full') : ''),
            postedAt: isoDate(j.aktuelleVeroeffentlichungsdatum),
            salaryText: '',
            description: [j.beruf, j.arbeitsort?.region].filter(Boolean).join(' · ')
          },
          'manual'
        )
        if (matchesQuery(job, { ...q, keywords: [], countries: [] })) yield job
      }
    }
  }
}

/**
 * Sweden: JobTech JobSearch (Arbetsförmedlingen). Open API, no key; job ad
 * data is CC0. See docs/sources/jobtech.md.
 */
const JOBTECH = 'https://jobsearch.api.jobtechdev.se/search'

interface JobTechHit {
  id: string
  headline?: string
  webpage_url?: string
  application_details?: { url?: string | null }
  employer?: { name?: string }
  workplace_address?: {
    municipality?: string | null
    city?: string | null
    country_code?: string | null
  }
  working_hours_type?: { label?: string | null }
  employment_type?: { label?: string | null }
  description?: { text?: string | null }
  publication_date?: string
  salary_description?: string | null
}

export const jobtech: SourceConnector = {
  id: 'jobtech',
  name: 'Arbetsförmedlingen JobTech (Sweden)',
  homepage: 'https://arbetsformedlingen.se/platsbanken/',
  kind: 'public_service',
  regions: ['SE'],
  applyMode: 'manual',
  credit: 'Arbetsförmedlingen',
  covers: (countries) => countries.includes('SE'),
  async *search(q, ctx) {
    const params = new URLSearchParams({ limit: '100' })
    if (q.keywords.length) params.set('q', q.keywords.slice(0, 6).join(' '))
    if (q.since) params.set('published-after', q.since.toISOString().slice(0, 19))
    if (q.workModes.length === 1 && q.workModes[0] === 'remote') params.set('remote', 'true')
    const res = await ctx.fetchJson<{ hits?: JobTechHit[] }>(`${JOBTECH}?${params}`)
    for (const h of res.hits ?? []) {
      const hours = h.working_hours_type?.label ?? ''
      const job = finish(
        {
          sourceId: 'jobtech',
          sourceJobId: h.id,
          url: h.webpage_url || `https://arbetsformedlingen.se/platsbanken/annonser/${h.id}`,
          applyUrl: h.application_details?.url ?? '',
          company: h.employer?.name ?? '',
          title: h.headline ?? '',
          country: 'SE',
          city: h.workplace_address?.municipality ?? h.workplace_address?.city ?? '',
          workMode: /distans|remote/i.test(`${h.headline} ${h.description?.text ?? ''}`)
            ? 'remote'
            : 'unknown',
          employmentType: /deltid/i.test(hours)
            ? 'part_time'
            : /heltid/i.test(hours)
              ? 'full_time'
              : toEmployment(h.employment_type?.label),
          postedAt: isoDate(h.publication_date),
          salaryText: h.salary_description ?? '',
          description: stripHtml(h.description?.text ?? '')
        },
        'manual'
      )
      if (matchesQuery(job, { ...q, keywords: [], countries: [] })) yield job
    }
  }
}
