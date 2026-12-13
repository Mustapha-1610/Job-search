import { topTerms, type SourceConnector } from './types'
import { countryFor, finish, isoDate, stripHtml, toEmployment } from './util'

/**
 * Job searches that span every company using one hiring platform. These are the
 * platforms' own public job-seeker searches (no key); jobs link to the company's
 * page on that platform, where the user applies.
 */

/** Jobs by Workable: every open job of the ~30,000 companies hiring with Workable. */
const regionNames = new Intl.DisplayNames(['en'], { type: 'region' })
const countryName = (code: string): string => regionNames.of(code) ?? code

export const workableSearch: SourceConnector = {
  id: 'workable-jobs',
  name: 'Jobs by Workable (all Workable companies)',
  homepage: 'https://jobs.workable.com',
  kind: 'ats',
  regions: 'global',
  tags: ['aggregator'],
  applyMode: 'assisted',
  credit: 'Jobs by Workable',
  covers: () => true,
  async *search(q, ctx) {
    const terms = q.keywords.length > 0 ? topTerms(q, 1, 3) : ['']
    const places = q.countries.length
      ? q.countries
          .map((c) => (c === 'REMOTE' ? '' : countryName(c)))
          .filter((x, i, a) => a.indexOf(x) === i)
      : ['']
    const seen = new Set<string>()
    for (const term of terms) {
      for (const place of places.slice(0, 10)) {
        let token: string | undefined
        for (let page = 0; page < 2; page++) {
          const params = new URLSearchParams()
          if (term) params.set('query', term)
          if (place) params.set('location', place)
          if (!place || (q.workModes.length === 1 && q.workModes[0] === 'remote'))
            params.set('workplace', 'remote')
          if (token) params.set('pageToken', token)
          const res = await ctx.fetchJson<{
            nextPageToken?: string
            jobs: {
              id: string
              title: string
              description?: string
              requirementsSection?: string
              employmentType?: string
              url: string
              locations?: string[]
              location?: { city?: string; subregion?: string | null; countryName?: string }
              created?: string
              workplace?: string
              company?: { title?: string }
            }[]
          }>(`https://jobs.workable.com/api/v1/jobs?${params}`)
          for (const r of res.jobs ?? []) {
            if (seen.has(r.id)) continue
            seen.add(r.id)
            const workMode =
              r.workplace === 'remote'
                ? 'remote'
                : r.workplace === 'hybrid'
                  ? 'hybrid'
                  : r.workplace === 'on_site'
                    ? 'onsite'
                    : 'unknown'
            const loc = [r.location?.city, r.location?.countryName].filter(Boolean).join(', ')
            const job = finish(
              {
                sourceId: 'workable-jobs',
                sourceJobId: r.id,
                url: r.url,
                applyUrl: '',
                company: r.company?.title ?? '',
                title: r.title,
                country:
                  countryFor(null, r.location?.countryName ?? loc, workMode) ||
                  (workMode === 'remote' ? 'REMOTE' : ''),
                city: loc,
                workMode,
                employmentType: toEmployment(r.employmentType),
                postedAt: isoDate(r.created),
                salaryText: '',
                description: stripHtml(`${r.description ?? ''}\n${r.requirementsSection ?? ''}`)
              },
              'assisted'
            )
            if (ctx.keep(job, { ...q, keywords: term ? [] : q.keywords })) yield job
          }
          token = res.nextPageToken
          if (!token) break
        }
      }
    }
  }
}
