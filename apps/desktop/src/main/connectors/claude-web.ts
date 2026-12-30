import type { ClaudeSearchDepth, Cv, Profile } from '@shared/types'
import { countryName } from '@shared/countries'
import { INDEED_HOST } from '@shared/externalSearch'
import { canonicalJobUrl } from '@shared/jobUrl'
import { z } from 'zod'
import type { LlmClient, SeenPage } from '../ai/client'
import { jsonSchemaOf } from '../ai/json'
import { ModelOfflineError } from '../ai/offline'
import { languageName } from '../ai/tasks'
import { fill, PROMPTS } from '../prompts'
import { findJsonLdJobs } from '../platform/check'
import { detectAts } from './ats'
import {
  CLOSED_AD,
  topTerms,
  type NormalizedJob,
  type SearchQuery,
  type SourceConnector
} from './types'
import { countryFor, finish, internshipOnly, isoDate, stripHtml } from './util'

/**
 * Lets Claude search the public web for ads, including sites the app must never
 * read itself (LinkedIn, Indeed, StepStone...). Those are found through the
 * search engine's index only: nothing opens or signs in to them. The app then
 * checks that every returned link really came out of a search. See
 * docs/sources/claude-web.md.
 */

/** Sites whose terms forbid automated access: found through search, never opened. */
export const NEVER_OPEN = [
  'linkedin.com',
  'indeed.com',
  'glassdoor.com',
  'glassdoor.fr',
  'glassdoor.co.uk',
  'glassdoor.de',
  'glassdoor.it',
  'stepstone.de',
  'stepstone.fr',
  'stepstone.be',
  'stepstone.nl',
  'stepstone.at',
  'totaljobs.com',
  'monster.com',
  'monster.fr',
  'monster.de',
  'monster.co.uk',
  'ziprecruiter.com',
  'ziprecruiter.co.uk',
  'simplyhired.com',
  'careerbuilder.com',
  'dice.com',
  'wellfound.com',
  'joinhandshake.com',
  'welcometothejungle.com',
  'jobteaser.com',
  'hellowork.com',
  'apec.fr',
  'cadremploi.fr',
  'meteojob.com',
  'infojobs.net',
  'infojobs.it',
  'bayt.com',
  'gulftalent.com',
  'naukrigulf.com',
  'tanitjobs.com',
  'keejob.com'
]

const ATS_SITES = [
  'jobs.lever.co',
  'jobs.eu.lever.co',
  'boards.greenhouse.io',
  'job-boards.greenhouse.io',
  'job-boards.eu.greenhouse.io',
  'jobs.ashbyhq.com',
  'jobs.smartrecruiters.com',
  'apply.workable.com',
  'jobs.workable.com',
  'recruitee.com',
  'teamtailor.com',
  'jobs.personio.com',
  'jobs.personio.de'
]

const neverOpened = (site: string): boolean =>
  NEVER_OPEN.some((d) => site === d || site.endsWith(`.${d}`))

export interface Lane {
  id: string
  /** Shown in the progress line. */
  name: string
  sites: string[]
  /** What this round looks at, in words. */
  focus: string
  /** Search phrases to start with. */
  phrases: string[]
}

const FRENCH = ['FR', 'BE', 'CH', 'LU', 'CA']
const DEPTH: Record<ClaudeSearchDepth, { lanes: number; searches: number; pages: number }> = {
  quick: { lanes: 5, searches: 4, pages: 3 },
  normal: { lanes: 9, searches: 6, pages: 5 },
  deep: { lanes: 13, searches: 10, pages: 10 }
}

/** The rounds of a search, most useful first; each one is a separate Claude run. */
export function planLanes(q: SearchQuery, depth: ClaudeSearchDepth): Lane[] {
  const speaks = (l: string): boolean => !q.languages?.length || q.languages.includes(l)
  const world = q.countries.includes('REMOTE') || q.countries.length === 0
  const french = q.countries.filter((c) => FRENCH.includes(c))
  const others = q.countries.filter((c) => c !== 'REMOTE' && !FRENCH.includes(c))
  const inFrench = speaks('fr') && (french.length > 0 || world)
  const wantsUs = world || q.countries.includes('US') || q.countries.includes('CA')
  const wantsEurope = world || q.countries.some((c) => c !== 'US' && c !== 'CA')
  const remote = q.workModes.length === 1 && q.workModes[0] === 'remote'
  const interns = internshipOnly(q)

  const en = topTerms(q, 2, 4, 'en').map((t) => (remote ? `${t} remote` : t))
  const fr = topTerms(q, 2, 4, 'fr').map((t) => (remote ? `${t} télétravail` : t))
  const names = (codes: string[]): string => codes.map(countryName).join(', ')
  const frenchPlaces = names(french.length > 0 ? french : ['FR', 'BE', 'CH', 'LU'])
  const otherPlaces = [
    others.length > 0 ? names(others) : '',
    world ? 'Europe-wide, United States and worldwide remote ads' : ''
  ]
    .filter(Boolean)
    .join('; ')
  const indeed = (codes: string[]): string[] => [
    ...new Set(codes.map((c) => INDEED_HOST[c]).filter((h): h is string => !!h))
  ]

  const lanes: (Lane | null)[] = [
    inFrench
      ? {
          id: 'linkedin-fr',
          name: 'LinkedIn (French)',
          sites: ['linkedin.com'],
          focus: `Ads on LinkedIn Jobs in French, for ${frenchPlaces}. Titles of single ads read like "Company recrute pour des postes de Title (City)" with /jobs/view/ in the address, so searches with "recrute stage" and a city or technology find them. People's profiles and posts are not ads.`,
          phrases: fr
        }
      : null,
    inFrench
      ? {
          id: 'indeed-fr',
          name: 'Indeed (French)',
          sites: indeed(french.length > 0 ? french : ['FR', 'BE', 'CH', 'LU']),
          focus: `The French-speaking Indeed sites, for ${frenchPlaces}. Results are mostly list pages: read the ads they name.`,
          phrases: fr
        }
      : null,
    {
      id: 'companies-en',
      name: 'Company career pages',
      sites: ATS_SITES,
      focus: `Ads on the hiring pages of companies themselves, in ${otherPlaces || frenchPlaces}. These pages can be opened: check each ad.`,
      phrases: en
    },
    otherPlaces && speaks('en')
      ? {
          id: 'linkedin-intl',
          name: 'LinkedIn (international)',
          sites: ['linkedin.com'],
          focus: `Ads on LinkedIn Jobs in English: ${otherPlaces}. Titles of single ads read like "Company hiring Title in City" with /jobs/view/ in the address, so searches with "hiring intern" and a city or technology find them. People's profiles and posts are not ads.`,
          phrases: en
        }
      : null,
    inFrench
      ? {
          id: 'boards-fr',
          name: 'Welcome to the Jungle, HelloWork, JobTeaser',
          sites: ['welcometothejungle.com', 'hellowork.com', 'jobteaser.com', 'free-work.com'],
          focus: 'The largest French job boards after Indeed and LinkedIn.',
          phrases: fr
        }
      : null,
    otherPlaces && speaks('en')
      ? {
          id: 'indeed-intl',
          name: 'Indeed (Europe and US)',
          sites: indeed([
            ...(wantsUs ? ['US'] : []),
            ...others,
            ...(world ? ['GB', 'IE', 'NL', 'DE'] : [])
          ]),
          focus: `Indeed's sites for ${otherPlaces}. Results are mostly list pages: read the ads they name.`,
          phrases: en
        }
      : null,
    inFrench && interns
      ? {
          id: 'stages-fr',
          name: 'French internship sites',
          sites: [
            'letudiant.fr',
            'iquesta.com',
            'studentjob.fr',
            '1jeune1solution.gouv.fr',
            'francetravail.fr',
            'stage.fr',
            'directetudiant.com',
            'apec.fr'
          ],
          focus: 'French sites that specialise in internships (stages) and first jobs.',
          phrases: fr
        }
      : null,
    wantsEurope
      ? {
          id: 'stepstone',
          name: 'StepStone, Totaljobs and other European boards',
          sites: [
            'stepstone.de',
            'stepstone.fr',
            'stepstone.be',
            'stepstone.nl',
            'totaljobs.com',
            'jobs.ch',
            'irishjobs.ie',
            'wearedevelopers.com',
            'eu-startups.com',
            'europelanguagejobs.com'
          ],
          focus: `Large European boards, for jobs done in ${[
            speaks('en') ? 'English' : '',
            speaks('fr') ? 'French' : ''
          ]
            .filter(Boolean)
            .join(' or ')}.`,
          phrases: en
        }
      : null,
    remote || world
      ? {
          id: 'remote-boards',
          name: 'Remote job boards',
          sites: [
            'remoterocketship.com',
            'weworkremotely.com',
            'remote.co',
            'dailyremote.com',
            'justremote.co',
            'himalayas.app',
            'remotive.com',
            'flexjobs.com'
          ],
          focus: 'Boards that only list remote work, for people outside the employer country.',
          phrases: en
        }
      : null,
    inFrench
      ? {
          id: 'companies-fr',
          name: 'French company career pages',
          sites: [...ATS_SITES, 'jobs.stationf.co', 'taleez.com', 'flatchr.io', 'softy.pro'],
          focus: `Ads in French on the hiring pages of companies and start-ups in ${frenchPlaces}. These pages can be opened: check each ad.`,
          phrases: fr
        }
      : null,
    wantsUs && speaks('en')
      ? {
          id: 'us-boards',
          name: 'Glassdoor, Built In and other US boards',
          sites: [
            'glassdoor.com',
            'builtin.com',
            'wellfound.com',
            'ziprecruiter.com',
            'simplyhired.com',
            'internships.com',
            'wayup.com'
          ],
          focus:
            'Large United States boards. The candidate lives abroad, so look for ads that hire remotely outside the US or say nothing against it.',
          phrases: en
        }
      : null,
    {
      id: 'open-web',
      name: 'The wider web',
      sites: [],
      focus:
        'No fixed sites. Look for ads the big boards miss: start-ups, open-source programmes, research labs, European internship programmes, community lists of open internships, and career pages.',
      phrases: [...en.slice(0, 2), ...(inFrench ? fr.slice(0, 2) : [])]
    },
    inFrench
      ? {
          id: 'open-web-fr',
          name: 'The wider web, in French',
          sites: [],
          focus:
            "No fixed sites. French start-ups, agencies, associations, schools' public offer pages and tech communities that publish offers on their own site.",
          phrases: fr
        }
      : null
  ]
  return lanes
    .filter((l): l is Lane => !!l && (l.sites.length > 0 || l.id.startsWith('open')))
    .slice(0, DEPTH[depth].lanes)
}

/** Technologies from the CV's skills lines; never the name, contacts or employers. */
export function cvSkills(cvs: Cv[]): string {
  const lines = cvs.flatMap((cv) =>
    cv.content.sections
      .filter((s) => /skill|comp[ée]tence|competenz|technolog|langages/i.test(s.title))
      .flatMap((s) => [...s.lines.map((l) => l.text), ...s.entries.map((e) => e.description)])
  )
  return [...new Set(lines)].filter(Boolean).join('; ').slice(0, 600)
}

const list = (xs: string[]): string => xs.join(' or ').replace(/_/g, '-')

export function lanePrompt(
  lane: Lane,
  q: SearchQuery,
  about: { country: string; skills: string; canWorkIn?: string[] },
  today: Date
): string {
  const day = (d: Date): string => d.toISOString().slice(0, 10)
  const homes = [...new Set([about.country, ...(about.canWorkIn ?? [])])].filter(Boolean)
  const places = q.countries.map((c) => (c === 'REMOTE' ? 'remote from anywhere' : countryName(c)))
  return [
    `Today is ${day(today)}.`,
    '',
    'THE REQUEST',
    `Roles: ${q.titles.map((t) => t.terms.slice(0, 5).join(', ')).join(' / ') || 'any'}`,
    q.employmentTypes.length ? `Contract: ${list(q.employmentTypes)} only` : 'Contract: any',
    q.workModes.length ? `Work mode: ${list(q.workModes)} only` : 'Work mode: any',
    places.length ? `Countries: ${places.join(', ')}` : '',
    q.languages?.length
      ? `Working language: ${list(q.languages.map(languageName))}; leave out jobs that need another language`
      : '',
    typeof q.maxExperience === 'number'
      ? `Experience: leave out jobs that require more than ${q.maxExperience} years`
      : '',
    q.since ? `Posted since: ${day(q.since)}` : '',
    q.includeKeywords.length ? `Must mention: ${q.includeKeywords.join(', ')}` : '',
    q.excludeKeywords.length ? `Leave out ads that mention: ${q.excludeKeywords.join(', ')}` : '',
    about.skills ? `Candidate's skills: ${about.skills}` : '',
    about.country ? `The candidate lives in ${countryName(about.country)}.` : '',
    about.country && (q.workModes.length === 0 || q.workModes.includes('remote'))
      ? `Leave out remote ads that only take people who live in, or already have the right to work in, a country other than ${homes.map(countryName).join(' or ')} (for example "Remote, US only" or "must be authorized to work in the US"). Keep ads open to several countries or to anyone, and ads that don't say.`
      : '',
    '',
    `THIS ROUND: ${lane.name}`,
    lane.focus,
    lane.sites.length ? `Sites (allowed_domains): ${lane.sites.join(', ')}` : '',
    lane.sites.length && lane.sites.every(neverOpened)
      ? "None of these sites can be opened. Don't try; search again with other words instead."
      : '',
    `Suggested phrases: ${lane.phrases.join(' | ')}`
  ]
    .filter((l, i, a) => l !== '' || a[i - 1] !== '')
    .join('\n')
}

const foundSchema = z.object({
  jobs: z.array(
    z.object({
      title: z.string(),
      company: z.string(),
      url: z.string(),
      linkKind: z.enum(['posting', 'list']),
      location: z.string(),
      country: z.string(),
      workMode: z.enum(['remote', 'hybrid', 'onsite', 'unknown']),
      contract: z.enum([
        'internship',
        'apprenticeship',
        'full_time',
        'part_time',
        'contract',
        'unknown'
      ]),
      posted: z.string(),
      summary: z.string(),
      salary: z.string()
    })
  )
})
export type FoundJob = z.infer<typeof foundSchema>['jobs'][number]

const FOUND_JSON_SCHEMA = jsonSchemaOf(foundSchema)

const slug = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/**
 * Turns one answer into a job, or null when its link never appeared in the
 * search results: a made-up link is the one mistake the app can catch for sure.
 */
export function foundToJob(r: FoundJob, pages: Map<string, SeenPage>): NormalizedJob | null {
  const key = canonicalJobUrl(r.url)
  const page = pages.get(key)
  if (!page || !r.title.trim()) return null
  // A search page can't be an ad, whatever the answer says.
  const isList = r.linkKind === 'list' || /\/q-|\/jobs\/search|[?&]q=|-jobs(-|$|\?)/i.test(key)
  const ats = detectAts(key)
  const url = ats === 'linkedin' || ats === 'indeed' ? key : page.url
  return finish(
    {
      sourceId: 'claude-web',
      sourceJobId: isList ? `${key}#${slug(r.company)}|${slug(r.title)}` : key,
      url,
      applyUrl: !isList && ats !== 'unknown' && ats !== 'linkedin' && ats !== 'indeed' ? url : '',
      company: r.company.trim(),
      title: r.title.trim(),
      country: countryFor(/^[a-z]{2}$/i.test(r.country) ? r.country : null, r.location, r.workMode),
      city: r.location.trim(),
      workMode: r.workMode,
      employmentType: r.contract === 'apprenticeship' ? 'unknown' : r.contract,
      postedAt: /^\d{4}-\d{2}-\d{2}$/.test(r.posted) ? isoDate(r.posted) : null,
      salaryText: r.salary.trim(),
      description: r.summary.trim()
    },
    'manual'
  )
}

export interface ClaudeWebDeps {
  llm: () => LlmClient | null
  profile: () => Profile
  cvs: () => Cv[]
  depth: () => ClaudeSearchDepth
}

/** `only` limits the search to some rounds (live tests). */
export function claudeWebConnector(deps: ClaudeWebDeps, only?: string[]): SourceConnector {
  return {
    id: 'claude-web',
    name: 'Claude web search (LinkedIn, Indeed, StepStone, Welcome to the Jungle, …)',
    homepage: 'https://claude.ai',
    kind: 'job_board',
    regions: 'global',
    tags: ['aggregator'],
    applyMode: 'manual',
    credit: 'web search',
    covers: () => !!deps.llm()?.research,
    async *search(q, ctx) {
      const llm = deps.llm()
      if (!llm?.research) return
      const depth = deps.depth()
      const { searches, pages: maxPages } = DEPTH[depth]
      const lanes = only
        ? planLanes(q, 'deep').filter((l) => only.includes(l.id))
        : planLanes(q, depth)
      const profile = deps.profile()
      const about = {
        country: profile.country,
        skills: cvSkills(deps.cvs()),
        canWorkIn: profile.workAuthorizations
          .filter((w) => w.canWork === 'full')
          .map((w) => w.country)
      }
      const system = fill(PROMPTS.webSearch, {
        searches: String(searches),
        pages: String(maxPages)
      })
      // One failure that affects every round (plan limit, signed out) stops the rest.
      const stop = new AbortController()
      const signal = AbortSignal.any([ctx.signal, stop.signal])
      const results: NormalizedJob[] = []
      const errors: string[] = []
      let fatal: Error | null = null
      let done = 0
      let invented = 0
      let wake: (() => void) | null = null
      const notify = (): void => {
        wake?.()
        wake = null
      }
      const progress = (what: string): void => ctx.log(`${done}/${lanes.length} · ${what}`)
      progress(lanes[0]?.name ?? '')

      const run = async (lane: Lane): Promise<void> => {
        try {
          const res = await llm.research!({
            system,
            prompt: lanePrompt(lane, q, about, new Date()),
            jsonSchema: FOUND_JSON_SCHEMA,
            effort: 'medium',
            neverOpen: NEVER_OPEN,
            signal,
            onProgress: (what) => progress(`${lane.name}: ${what}`)
          })
          const parsed = foundSchema.safeParse(res.structured)
          if (!parsed.success) throw new Error('unreadable answer')
          for (const r of parsed.data.jobs) {
            const job = foundToJob(r, res.pages)
            if (!job) invented++
            else if (!(r.contract === 'apprenticeship' && internshipOnly(q))) results.push(job)
          }
        } catch (err) {
          if (signal.aborted) return
          if (err instanceof ModelOfflineError) {
            fatal = err
            stop.abort()
          } else errors.push(`${lane.name}: ${err instanceof Error ? err.message : String(err)}`)
        } finally {
          done++
          progress(lane.name)
          notify()
        }
      }

      let running = true
      const all = Promise.all(lanes.map(run)).then(() => {
        running = false
        notify()
      })
      const seen = new Set<string>()
      while (running || results.length > 0) {
        const job = results.shift()
        if (!job) {
          await new Promise<void>((r) => (wake = r))
          continue
        }
        if (seen.has(job.sourceJobId)) continue
        seen.add(job.sourceJobId)
        // The rounds already searched by role, so the title needs no keyword match here.
        if (ctx.keep(job, { ...q, keywords: [] })) yield job
      }
      await all
      if (fatal) throw fatal
      if (errors.length === lanes.length && lanes.length > 0) throw new Error(errors[0])
      ctx.log(
        [
          `${lanes.length - errors.length} of ${lanes.length} searches finished`,
          invented ? `${invented} unverifiable links removed` : '',
          errors[0] ?? ''
        ]
          .filter(Boolean)
          .join('; ')
      )
    },
    /** Reads the full ad on a company hiring page; every other site stays unopened. */
    async details(sourceJobId, ctx) {
      const ats = detectAts(sourceJobId)
      if (sourceJobId.includes('#') || ['unknown', 'linkedin', 'indeed', 'workday'].includes(ats))
        return null
      let html: string
      try {
        html = await ctx.fetchText(sourceJobId, { headers: { accept: 'text/html,*/*' } })
      } catch (err) {
        return /answered (404|410)/.test(String(err)) ? CLOSED_AD : null
      }
      const ad = findJsonLdJobs(html)[0] as
        { description?: string; baseSalary?: unknown } | undefined
      return ad?.description ? stripHtml(ad.description).slice(0, 12_000) : null
    }
  }
}
