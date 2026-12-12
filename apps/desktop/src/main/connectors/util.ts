import type { EmploymentType, WorkMode } from '@shared/types'
import { guessCountry } from '@shared/countries'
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

export function toWorkMode(
  raw: string | null | undefined,
  remoteFlag?: boolean
): WorkMode | 'unknown' {
  const s = (raw ?? '').toLowerCase()
  if (s.includes('hybrid')) return 'hybrid'
  if (remoteFlag || s.includes('remote')) return 'remote'
  if (
    s.includes('on-site') ||
    s.includes('onsite') ||
    s.includes('office') ||
    s.includes('in person')
  )
    return 'onsite'
  return 'unknown'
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

/** Fills apply mode/ATS from the apply URL. */
export function finish(
  job: Omit<NormalizedJob, 'atsType' | 'applyMode'>,
  fallback: NormalizedJob['applyMode']
): NormalizedJob {
  const atsType = detectAts(job.applyUrl || job.url)
  return { ...job, atsType, applyMode: atsType === 'unknown' ? fallback : applyModeFor(atsType) }
}

/** Shared client-side filtering for sources that can't filter server-side. */
export function matchesQuery(job: NormalizedJob, q: SearchQuery): boolean {
  if (q.since && job.postedAt && new Date(job.postedAt) < q.since) return false
  if (q.countries.length > 0) {
    const okCountry =
      q.countries.includes(job.country) ||
      (job.workMode === 'remote' && (q.countries.includes('REMOTE') || job.country === 'REMOTE'))
    if (!okCountry) return false
  }
  if (q.workModes.length > 0 && job.workMode !== 'unknown' && !q.workModes.includes(job.workMode))
    return false
  if (
    q.employmentTypes.length > 0 &&
    job.employmentType !== 'unknown' &&
    !q.employmentTypes.includes(job.employmentType)
  ) {
    return false
  }
  const hay = `${job.title} ${job.description}`.toLowerCase()
  if (q.excludeKeywords.some((k) => k && hay.includes(k.toLowerCase()))) return false
  if (q.keywords.length > 0) {
    const title = job.title.toLowerCase()
    const hit = q.keywords.some((k) => {
      const words = k
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length > 2)
      return words.length > 0 && words.every((w) => title.includes(w) || hay.includes(` ${w} `))
    })
    if (!hit) return false
  }
  return true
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
