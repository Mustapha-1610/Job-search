import type { DropReason, EmploymentType, WorkMode } from '@shared/types'
import { guessCountry } from '@shared/countries'
import { detectLanguage } from '@shared/languages'
import { APPRENTICESHIP } from '@shared/match'
import { detectAts, applyModeFor } from './ats'
import type { NormalizedJob, SearchQuery } from './types'

export function stripHtml(html: string): string {
  return html
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/<(br|\/p|\/li|\/h\d|\/div)\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/<[a-z/][^>]*$/i, '') // a tag cut off at the end of a truncated feed
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n\s*\n+/g, '\n\n')
    .trim()
}

export function toEmployment(raw: string | null | undefined): EmploymentType | 'unknown' {
  const s = (raw ?? '').toLowerCase().replace(/[\s_-]/g, '')
  if (!s) return 'unknown'
  if (
    s.includes('intern') ||
    s.includes('stage') ||
    s.includes('tirocinio') ||
    s.includes('apprentice')
  )
    return 'internship'
  if (s.includes('part')) return 'part_time'
  if (
    s.includes('contract') ||
    s.includes('freelance') ||
    s.includes('temporary') ||
    s.includes('temp')
  )
    return 'contract'
  if (s.includes('full') || s.includes('permanent') || s.includes('directhire')) return 'full_time'
  return 'unknown'
}

const HYBRID_WORDS = /\b(hybrid|hybride|ibrido|h[íi]brido|hybrydow\w*|hybriden?)\b/i
const REMOTE_WORDS =
  /\b(remote|remotely|fully[- ]remote|work from home|wfh|home[- ]?office|homeoffice|t[ée]l[ée]travail|teletrabajo|telelavoro|smart[- ]working|remoto|en remoto|da remoto|a distanza|à distance|thuiswerk\w*|zdaln\w*|anywhere)\b/i
const ONSITE_WORDS =
  /\b(on-?site|in[- ]person|in office|office[- ]based|presencial|presenziale|in sede|sur site|en présentiel|pr[ée]sentiel|vor ort|stacjonarn\w*)\b/i

/**
 * Work mode from a source's own field or location text, in the languages our
 * sources use. "Hybrid" wins over "remote" ("hybrid, 2 days remote").
 */
export function toWorkMode(
  raw: string | null | undefined,
  remoteFlag?: boolean
): WorkMode | 'unknown' {
  const s = raw ?? ''
  if (HYBRID_WORDS.test(s)) return 'hybrid'
  if (remoteFlag || REMOTE_WORDS.test(s)) return 'remote'
  if (ONSITE_WORDS.test(s) || /\boffice\b/i.test(s)) return 'onsite'
  return 'unknown'
}

/** True when the search asks for remote jobs only (so sources can apply their own remote filter). */
export function remoteOnly(q: { workModes: string[] }): boolean {
  return q.workModes.length === 1 && q.workModes[0] === 'remote'
}

/** Country for a job: explicit code, else guessed from the location text, else REMOTE for remote jobs. */
export function countryFor(
  code: string | null | undefined,
  location: string,
  workMode: string
): string {
  if (code && /^[a-z]{2}$/i.test(code))
    return code.toUpperCase() === 'UK' ? 'GB' : code.toUpperCase()
  return guessCountry(location) ?? (workMode === 'remote' ? 'REMOTE' : '')
}

export function salaryText(
  min?: number | null,
  max?: number | null,
  currency?: string | null,
  period = 'year'
): string {
  if (!min && !max) return ''
  const fmt = (n: number): string => n.toLocaleString('en-US')
  const range = min && max && min !== max ? `${fmt(min)}–${fmt(max)}` : fmt((min || max)!)
  return `${range} ${currency ?? ''} / ${period}`.replace(/\s+/g, ' ').trim()
}

// "Early-stage startup" is not a stage, and work-study contracts (alternance) are not internships.
const INTERN_TITLE =
  /\b(intern|interns|internship|trainee|(?<!(early|late|growth|seed|multi|first|second)[- ]|\d[- ])stage|stagiaire|tirocinio|tirocinante|stagista|praktikum|praktikant|werkstudent|working student|becario|prácticas|graduate program)\b/i
const PART_TITLE =
  /\b(part[- ]?time|teilzeit|temps partiel|tempo parziale|mi-temps|minijob|media jornada)\b/i
const PART_TEXT =
  /\b(part[- ]?time (role|position|job|contract)|this is a part[- ]?time|\d{1,2}\s?(-|to)\s?\d{1,2} hours (per|a|\/) week|teilzeit|temps partiel|tempo parziale)\b/i
const INTERN_TEXT =
  /\b(this is an? (paid |unpaid |\d+-month )?internship|paid internship|unpaid internship|internship program|stage de fin d'études|tirocinio curriculare|tirocinio extracurriculare)\b/i

/**
 * Feeds label most jobs "full-time" even when the title says "Intern" or
 * "Part-time", so the title wins, then the feed's label, then clear phrases in the text.
 */
export function refineEmployment(
  type: NormalizedJob['employmentType'],
  title: string,
  description: string
): NormalizedJob['employmentType'] {
  if (INTERN_TITLE.test(title)) return 'internship'
  if (PART_TITLE.test(title)) return 'part_time'
  if (type !== 'unknown') return type
  const text = description.slice(0, 4000)
  if (INTERN_TEXT.test(text)) return 'internship'
  if (PART_TEXT.test(text)) return 'part_time'
  return type
}

/** Fills apply mode/ATS from the apply URL and fixes the employment type from the title. */
export function finish(
  job: Omit<NormalizedJob, 'atsType' | 'applyMode'>,
  fallback: NormalizedJob['applyMode']
): NormalizedJob {
  const atsType = detectAts(job.applyUrl || job.url)
  return {
    ...job,
    employmentType: refineEmployment(job.employmentType, job.title, job.description),
    atsType,
    applyMode: atsType === 'unknown' ? fallback : applyModeFor(atsType)
  }
}

/** Clear signs of an internship in the ad text ("stage" alone also means a phase in English). */
const INTERN_EVIDENCE =
  /(?<!\p{L})(internships?|interns?|stagiaires?|convention de stage|stage (de|conventionné|pfe)|stage d['’]|offre de stage|tirocini[oi]|stagist[ai]|praktik(um|ant|antin)|werkstudent(in)?|working student|pr[áa]cticas|becari[oa]s?)(?!\p{L})/iu
/** Title words for roles above the entry level. */
const SENIOR_TITLE =
  /(?<!\p{L})(senior|sr\.?|lead|principal|staff|head of|director|directeur|directrice|architecte?|confirmée?|expérimentée?|vp|chief|cto)(?!\p{L})/iu

/** True when the search asks for internships and nothing else. */
export function internshipOnly(q: { employmentTypes: string[] }): boolean {
  return q.employmentTypes.length === 1 && q.employmentTypes[0] === 'internship'
}

/** Why a job does not match the search, or null when it matches. */
export function explainQuery(job: NormalizedJob, q: SearchQuery): DropReason | null {
  if (q.since && job.postedAt && new Date(job.postedAt) < q.since) return 'date'
  if (q.countries.length > 0) {
    const okCountry =
      q.countries.includes(job.country) ||
      (job.workMode === 'remote' && (q.countries.includes('REMOTE') || job.country === 'REMOTE'))
    if (!okCountry) return 'country'
  }
  if (q.workModes.length > 0 && job.workMode !== 'unknown' && !q.workModes.includes(job.workMode))
    return 'workMode'
  // An empty field used to pass every filter. With a long ad that never mentions
  // remote work, or an ad with no sign of an internship, "unknown" means no.
  if (
    remoteOnly(q) &&
    job.workMode === 'unknown' &&
    job.description.length > 600 &&
    !REMOTE_WORDS.test(`${job.title} ${job.city} ${job.description}`)
  )
    return 'workMode'
  if (
    q.employmentTypes.length > 0 &&
    job.employmentType !== 'unknown' &&
    !q.employmentTypes.includes(job.employmentType)
  ) {
    return 'employment'
  }
  if (internshipOnly(q)) {
    if (
      job.employmentType === 'unknown' &&
      !INTERN_TITLE.test(job.title) &&
      !INTERN_EVIDENCE.test(job.description)
    )
      return 'employment'
    if (APPRENTICESHIP.test(job.title) && !/\b(stage|stagiaire|intern(ship)?)\b/i.test(job.title))
      return 'employment'
  }
  if (
    q.maxExperience !== undefined &&
    q.maxExperience !== null &&
    q.maxExperience <= 3 &&
    SENIOR_TITLE.test(job.title) &&
    !INTERN_TITLE.test(job.title)
  )
    return 'experience'
  if (q.languages?.length) {
    const lang = detectLanguage(job.description)
    if (lang && !q.languages.includes(lang)) return 'language'
  }
  const hay = ` ${job.title} ${job.description} `.toLowerCase()
  if (q.excludeKeywords.some((k) => k && hay.includes(k.toLowerCase()))) return 'excluded'
  if (q.keywords.length > 0) {
    const title = job.title.toLowerCase()
    const hit = q.keywords.some((k) => {
      const words = k
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length > 2)
      return words.length > 0 && words.every((w) => title.includes(w) || hay.includes(` ${w} `))
    })
    if (!hit) return 'keywords'
  }
  return null
}

/** Shared client-side filtering for sources that can't filter server-side. */
export function matchesQuery(job: NormalizedJob, q: SearchQuery): boolean {
  return explainQuery(job, q) === null
}

/** Parses a date from a job feed; returns null instead of throwing on odd formats. */
export function isoDate(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined || value === '') return null
  const tries: (string | number)[] =
    typeof value === 'number'
      ? [value < 1e12 ? value * 1000 : value]
      : [value, value.replace(' UTC', 'Z').replace(' ', 'T'), value.replace(' ', 'T') + 'Z']
  for (const v of tries) {
    const d = new Date(v)
    if (!Number.isNaN(d.getTime())) return d.toISOString()
  }
  return null
}
