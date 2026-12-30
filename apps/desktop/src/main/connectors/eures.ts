import { localExtras } from '../search/keywords'
import { EURES_COUNTRIES } from '@shared/countries'
import { plainTitles, topTerms, type SourceConnector } from './types'
import { finish, internshipOnly, stripHtml, toEmployment, isoDate } from './util'

const API = 'https://europa.eu/eures/api/jv-searchengine/public'

interface EuresVacancy {
  id: string
  title: string
  description?: string
  creationDate?: number
  locationMap?: Record<string, string[]>
  positionScheduleCodes?: string[]
  positionOfferingCode?: string
  employer?: { name?: string; website?: string | null }
  availableLanguages?: string[]
  translations?: Record<string, { title?: string; description?: string }>
}

const PERIOD = (since: Date | null): string | null => {
  if (!since) return null
  const days = (Date.now() - since.getTime()) / 86_400_000
  return days <= 1.1
    ? 'LAST_DAY'
    : days <= 3.1
      ? 'LAST_THREE_DAYS'
      : days <= 7.1
        ? 'LAST_WEEK'
        : 'LAST_MONTH'
}

export const eures: SourceConnector = {
  id: 'eures',
  name: 'EURES (European Commission)',
  homepage: 'https://eures.europa.eu',
  kind: 'public_service',
  regions: [...EURES_COUNTRIES],
  applyMode: 'manual',
  credit: 'EURES',
  covers: (countries) => countries.some((c) => EURES_COUNTRIES.has(c)),
  async *search(q, ctx) {
    const locationCodes = q.countries
      .filter((c) => EURES_COUNTRIES.has(c))
      .map((c) => c.toLowerCase())
    const schedule = [
      ...(q.employmentTypes.includes('full_time') ? ['fulltime'] : []),
      ...(q.employmentTypes.includes('part_time') ? ['parttime'] : [])
    ]
    const offering = [
      ...(q.employmentTypes.includes('internship') ? ['internship'] : []),
      ...(q.employmentTypes.includes('contract') ? ['contract', 'temporary'] : [])
    ]
    // Most ads are in the country's language: add local words ("sviluppatore") per role.
    const plain = plainTitles(q)
    const keywords =
      q.keywords.length > 0
        ? [
            ...topTerms(plain, 2, 3),
            // Words in the countries' languages ("sviluppatore" for IT), which
            // national ads use far more than the English title.
            ...localExtras(topTerms(plain, 1, 2), q.countries)
          ].slice(0, 6)
        : ['']
    const interns = internshipOnly(q)
    const requests = [
      ...keywords.map((keyword) => ({ keyword, offering })),
      // Many internships are filed without the internship label, so also search
      // for the phrase itself ("stage développeur") across all contract types.
      ...(interns ? topTerms(q, 2, 5) : []).map((keyword) => ({ keyword, offering: [] }))
    ]
    const seen = new Set<string>()
    for (const { keyword, offering } of requests) {
      for (let page = 1; page <= 2; page++) {
        const body = {
          resultsPerPage: 50,
          page,
          sortSearch: 'MOST_RECENT',
          keywords: keyword ? [{ keyword, specificSearchCode: 'EVERYWHERE' }] : [],
          publicationPeriod: PERIOD(q.since),
          occupationUris: [],
          skillUris: [],
          requiredExperienceCodes: [],
          positionScheduleCodes: schedule,
          sectorCodes: [],
          educationAndQualificationLevelCodes: [],
          positionOfferingCodes: offering,
          locationCodes,
          euresFlagCodes: [],
          otherBenefitsCodes: [],
          requiredLanguages: [],
          minNumberPost: null,
          sessionId: `jf-${Date.now()}`,
          userPreferredLanguage: null,
          requestLanguage: 'en'
        }
        const res = await ctx.fetchJson<{ numberRecords: number; jvs: EuresVacancy[] }>(
          `${API}/jv-search/search`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body)
          }
        )
        for (const v of res.jvs ?? []) {
          if (seen.has(v.id)) continue
          seen.add(v.id)
          const country = Object.keys(v.locationMap ?? {})[0]?.toUpperCase() ?? ''
          const lang = v.availableLanguages?.[0] ?? 'en'
          const tr = v.translations?.[lang] ?? {}
          const description = stripHtml(v.description || tr.description || '')
          const url = `https://europa.eu/eures/portal/jv-se/jv-details/${encodeURIComponent(v.id)}?lang=en`
          const job = finish(
            {
              sourceId: 'eures',
              sourceJobId: v.id,
              url,
              applyUrl: '',
              company: v.employer?.name ?? '',
              title: v.title || tr.title || '',
              country,
              city: '',
              workMode: /\b(remote|telelavoro|télétravail|homeoffice|smart working)\b/i.test(
                description
              )
                ? 'remote'
                : 'unknown',
              employmentType: toEmployment(
                v.positionOfferingCode === 'internship' || (interns && offering.length > 0)
                  ? 'internship'
                  : v.positionScheduleCodes?.[0]
              ),
              postedAt: isoDate(v.creationDate),
              salaryText: '',
              description
            },
            'manual'
          )
          if (ctx.keep(job, { ...q, keywords: [] })) yield job
        }
        if ((res.jvs?.length ?? 0) < 50) break
      }
    }
  }
}
