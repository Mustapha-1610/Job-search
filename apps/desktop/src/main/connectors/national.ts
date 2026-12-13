import type { NormalizedJob, SourceConnector } from './types'
import { guessCountry } from '@shared/countries'
import { withLocalKeywords } from '../search/keywords'
import { topTerms } from './types'
import { finish, isoDate, stripHtml, toEmployment } from './util'

/**
 * Germany: Bundesagentur für Arbeit Jobsuche. Public interface used by the
 * agency's own site and app; the client id `jobboerse-jobsuche` is the same
 * fixed value for everyone (not a personal key). See docs/sources/ba-jobsuche.md.
 */
const BA_BASE = 'https://rest.arbeitsagentur.de/jobboerse/jobsuche-service'
/** The agency moves its search path between versions; the current one first. */
const BA_PATHS = ['/pc/v6/jobs', '/pc/v4/app/jobs', '/pc/v4/jobs']
const BA_HEADERS = { 'X-API-Key': 'jobboerse-jobsuche', Accept: 'application/json' }

/** One ad, in either the v6 shape (ergebnisliste) or the older v4 shape (stellenangebote). */
interface BaJob {
  referenznummer?: string
  refnr?: string
  stellenangebotsTitel?: string
  titel?: string
  hauptberuf?: string
  beruf?: string
  alleBerufe?: string[]
  firma?: string
  arbeitgeber?: string
  stellenangebotsart?: string
  arbeitszeitVollzeit?: boolean
  stellenlokationen?: { adresse?: { ort?: string; region?: string; land?: string } }[]
  arbeitsort?: { ort?: string; region?: string; land?: string }
  datumErsteVeroeffentlichung?: string
  aktuelleVeroeffentlichungsdatum?: string
  veroeffentlichungszeitraum?: { von?: string }
  externeUrl?: string
}

type BaResponse = { ergebnisliste?: BaJob[]; stellenangebote?: BaJob[] }

/** BA gives the country as an upper-case German name ("DEUTSCHLAND", "PORTUGAL"). */
const BA_LANDS: Record<string, string> = {
  DEUTSCHLAND: 'DE',
  OESTERREICH: 'AT',
  ÖSTERREICH: 'AT',
  SCHWEIZ: 'CH',
  FRANKREICH: 'FR',
  ITALIEN: 'IT',
  SPANIEN: 'ES',
  PORTUGAL: 'PT',
  NIEDERLANDE: 'NL',
  BELGIEN: 'BE',
  LUXEMBURG: 'LU',
  POLEN: 'PL',
  TSCHECHIEN: 'CZ',
  DAENEMARK: 'DK',
  DÄNEMARK: 'DK',
  SCHWEDEN: 'SE',
  NORWEGEN: 'NO',
  FINNLAND: 'FI',
  IRLAND: 'IE',
  GRIECHENLAND: 'GR',
  UNGARN: 'HU',
  RUMAENIEN: 'RO',
  RUMÄNIEN: 'RO',
  KROATIEN: 'HR',
  SLOWAKEI: 'SK',
  SLOWENIEN: 'SI',
  BULGARIEN: 'BG',
  TUNESIEN: 'TN',
  MAROKKO: 'MA',
  'VEREINIGTES KOENIGREICH': 'GB',
  'VEREINIGTES KÖNIGREICH': 'GB',
  GROSSBRITANNIEN: 'GB',
  'VEREINIGTE STAATEN': 'US',
  USA: 'US',
  KANADA: 'CA',
  'VEREINIGTE ARABISCHE EMIRATE': 'AE',
  KATAR: 'QA'
}

function baCountry(land: string | undefined): string {
  if (!land) return 'DE'
  const key = land.trim().toUpperCase()
  return BA_LANDS[key] ?? guessCountry(land) ?? ''
}

function baToJob(j: BaJob, remote: boolean): NormalizedJob | null {
  const refnr = j.referenznummer ?? j.refnr
  const title = j.stellenangebotsTitel ?? j.titel ?? j.hauptberuf ?? j.beruf ?? ''
  if (!refnr || !title) return null
  const place = j.stellenlokationen?.[0]?.adresse ?? j.arbeitsort
  const kind = (j.stellenangebotsart ?? '').toUpperCase()
  const employmentType: NormalizedJob['employmentType'] = /PRAKTIKUM|TRAINEE/.test(kind)
    ? 'internship'
    : j.arbeitszeitVollzeit === true
      ? 'full_time'
      : j.arbeitszeitVollzeit === false
        ? 'part_time'
        : 'unknown'
  const jobs = [j.hauptberuf ?? j.beruf, ...(j.alleBerufe ?? [])].filter(
    (x, i, all): x is string => !!x && all.indexOf(x) === i
  )
  return finish(
    {
      sourceId: 'ba',
      sourceJobId: refnr,
      url: `https://www.arbeitsagentur.de/jobsuche/jobdetail/${encodeURIComponent(refnr)}`,
      applyUrl: j.externeUrl ?? '',
      company: j.firma ?? j.arbeitgeber ?? '',
      title,
      country: baCountry(place?.land),
      city: place?.ort ?? '',
      workMode: remote ? 'remote' : 'unknown',
      employmentType,
      // The current publication start; the first publication is often weeks older.
      postedAt: isoDate(
        j.veroeffentlichungszeitraum?.von ??
          j.aktuelleVeroeffentlichungsdatum ??
          j.datumErsteVeroeffentlichung
      ),
      salaryText: '',
      description: [jobs.join(', '), place?.region?.replace(/_/g, ' ').toLowerCase()]
        .filter(Boolean)
        .join(' · ')
    },
    'manual'
  )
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
    const remoteOnly = q.workModes.length === 1 && q.workModes[0] === 'remote'
    const keywords =
      q.keywords.length > 0
        ? [
            ...topTerms(q, 2, 3),
            ...withLocalKeywords(q.keywords, ['DE']).slice(q.keywords.length)
          ].slice(0, 5)
        : ['']
    const seen = new Set<string>()
    for (const was of keywords) {
      const params = new URLSearchParams({ page: '1', size: '50', pav: 'false' })
      if (was) params.set('was', was)
      if (days !== null) params.set('veroeffentlichtseit', String(days))
      if (hours.length) params.set('arbeitszeit', hours.join(';'))
      params.set('angebotsart', internshipOnly ? '34' : '1')
      let res: BaResponse | null = null
      let lastError: unknown = null
      for (const path of BA_PATHS) {
        try {
          res = await ctx.fetchJson<BaResponse>(`${BA_BASE}${path}?${params}`, {
            headers: BA_HEADERS
          })
          break
        } catch (err) {
          lastError = err
        }
      }
      if (!res) throw lastError
      for (const raw of res.ergebnisliste ?? res.stellenangebote ?? []) {
        const job = baToJob(raw, remoteOnly)
        if (!job || seen.has(job.sourceJobId)) continue
        seen.add(job.sourceJobId)
        if (internshipOnly) job.employmentType = 'internship'
        if (ctx.keep(job, { ...q, keywords: [], countries: [] })) yield job
      }
    }
  },
  async details(refnr, ctx) {
    const id = Buffer.from(refnr, 'utf8').toString('base64')
    const d = await ctx.fetchJson<{
      stellenangebotsBeschreibung?: string
      stellenbeschreibung?: string
    }>(`${BA_BASE}/pc/v4/jobdetails/${id}`, { headers: BA_HEADERS })
    const text = d.stellenangebotsBeschreibung ?? d.stellenbeschreibung ?? ''
    return text ? stripHtml(text).slice(0, 12_000) : null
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
    if (q.keywords.length) params.set('q', topTerms(q, 1, 3).join(' '))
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
      if (ctx.keep(job, { ...q, keywords: [], countries: [] })) yield job
    }
  }
}
