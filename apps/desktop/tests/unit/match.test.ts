import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { EMPTY_PROFILE, type AdFacts, type SearchFilters } from '@shared/types'
import { detectLanguage, languageCode } from '@shared/languages'
import { checkFilters } from '@shared/match'
import { canonicalJobUrl, siteOf } from '@shared/jobUrl'
import type { LlmClient } from '../../src/main/ai/client'
import { candidateSummary, capScore, rankSchema } from '../../src/main/ai/tasks'
import type { NormalizedJob, SourceConnector } from '../../src/main/connectors/types'
import { topTerms } from '../../src/main/connectors/types'
import { explainQuery, refineEmployment } from '../../src/main/connectors/util'
import { openDatabase } from '../../src/main/db/client'
import { Repo } from '../../src/main/db/repo'
import { RANK_PROMPT_VERSION } from '../../src/main/prompts'
import { buildQuery, SearchService } from '../../src/main/search/service'

const facts = (over: Partial<AdFacts> = {}): AdFacts => ({
  workMode: 'remote',
  contract: 'internship',
  minYears: null,
  languages: ['en'],
  openToMe: 'yes',
  openToMeWhy: '',
  closed: false,
  ...over
})

const filters = (over: Partial<SearchFilters> = {}): SearchFilters => ({
  targetIds: [1],
  countries: ['FR', 'REMOTE'],
  workModes: ['remote'],
  employmentTypes: ['internship'],
  postedWithin: 'any',
  includeKeywords: [],
  excludeKeywords: [],
  languages: ['en', 'fr'],
  maxExperience: 2,
  ...over
})

const job = (over: Partial<NormalizedJob> = {}): NormalizedJob => ({
  sourceId: 'x',
  sourceJobId: '1',
  url: 'https://example.com/1',
  applyUrl: '',
  company: 'Acme',
  title: 'Stage développeur web',
  country: 'FR',
  city: 'Paris',
  workMode: 'unknown',
  employmentType: 'unknown',
  postedAt: null,
  salaryText: '',
  description: '',
  atsType: 'unknown',
  applyMode: 'manual',
  ...over
})

const target = {
  id: 1,
  label: 'Software engineer',
  keywords: [],
  excludeKeywords: [],
  cvId: null
}

describe('filters checked against what the ad says', () => {
  it('confirms a remote internship', () => {
    expect(checkFilters(job(), facts(), filters())).toEqual({ verdict: 'match', issues: [] })
  })

  it('rejects ads whose text contradicts the filters, even when the source left the field empty', () => {
    const bad = (f: Partial<AdFacts>) => checkFilters(job(), facts(f), filters())
    expect(bad({ workMode: 'hybrid' })).toEqual({ verdict: 'mismatch', issues: ['workMode'] })
    expect(bad({ contract: 'full_time' }).issues).toEqual(['employment'])
    expect(bad({ contract: 'apprenticeship' }).issues).toEqual(['apprenticeship'])
    expect(bad({ minYears: 3 }).issues).toEqual(['experience'])
    expect(bad({ languages: ['fr', 'German'] }).issues).toEqual(['language'])
    expect(bad({ openToMe: 'no' }).issues).toEqual(['notOpen'])
    expect(bad({ closed: true }).issues).toEqual(['closed'])
  })

  it('says "unclear" instead of hiding what the ad does not state', () => {
    expect(checkFilters(job(), facts({ workMode: 'unknown' }), filters())).toEqual({
      verdict: 'unclear',
      issues: ['workMode']
    })
    expect(checkFilters(job(), null, filters()).verdict).toBe('unclear')
  })

  it('knows alternance is not a stage without the model', () => {
    const v = checkFilters(
      job({
        title: 'Alternance développeur web',
        employmentType: 'internship',
        workMode: 'remote'
      }),
      null,
      filters()
    )
    expect(v.issues).toEqual(['apprenticeship'])
  })
})

describe('source filters no longer let empty fields through', () => {
  const q = buildQuery(filters(), [target])
  const long = 'Nous développons une plateforme web pour nos clients et leurs équipes. '.repeat(12)

  it('drops ads with no sign of an internship when only internships are wanted', () => {
    expect(explainQuery(job({ title: 'Développeur web', description: long }), q)).toBe('workMode')
    expect(
      explainQuery(job({ title: 'Développeur web', workMode: 'remote', description: long }), q)
    ).toBe('employment')
    expect(explainQuery(job({ workMode: 'remote', description: long }), q)).toBeNull()
  })

  it('keeps an ad whose text mentions remote work or is too short to tell', () => {
    expect(explainQuery(job({ description: `${long} Télétravail complet.` }), q)).toBeNull()
    expect(explainQuery(job({ description: 'Stage de 6 mois' }), q)).toBeNull()
  })

  it('drops senior titles, apprenticeships and ads in other languages', () => {
    const wide = buildQuery(filters({ workModes: [], employmentTypes: [] }), [target])
    expect(explainQuery(job({ title: 'Senior Software Engineer' }), wide)).toBe('experience')
    expect(explainQuery(job({ title: 'Développeur web confirmé' }), wide)).toBe('experience')
    expect(explainQuery(job({ title: 'Junior software engineer' }), wide)).toBeNull()
    expect(
      explainQuery(job({ title: 'Alternance développeur', employmentType: 'internship' }), q)
    ).toBe('employment')
    const german =
      'Wir suchen für unser Team in Berlin eine Person, die mit uns Software entwickelt und die Kunden bei der Einführung begleitet. '.repeat(
        3
      )
    expect(explainQuery(job({ title: 'Developer', description: german }), wide)).toBe('language')
  })

  it('does not take an early-stage startup or an alternance for an internship', () => {
    expect(refineEmployment('unknown', 'Engineer at early-stage startup', '')).toBe('unknown')
    expect(refineEmployment('unknown', 'Alternance développeur web', '')).toBe('unknown')
    expect(refineEmployment('unknown', 'Stage développeur web', '')).toBe('internship')
  })

  it('searches for internships by name, in the languages of the countries', () => {
    expect(topTerms(q, 1, 3)).toEqual(['software engineer intern', 'stage développeur'])
    expect(topTerms(q, 1, 3, 'fr')[0]).toBe('stage développeur')
    const all = buildQuery(filters({ employmentTypes: [] }), [target])
    expect(topTerms(all, 1, 3)).toEqual(['Software engineer'])
  })
})

describe('languages', () => {
  it('reads language names as people type them', () => {
    expect(languageCode('Français (B2)')).toBe('fr')
    expect(languageCode('Anglais')).toBe('en')
    expect(languageCode('Klingon')).toBeNull()
  })
  it('detects the language of an ad and stays silent on short text', () => {
    expect(
      detectLanguage(
        'You will work with our team and the product owners to build features. '.repeat(5)
      )
    ).toBe('en')
    expect(detectLanguage('Développeur web')).toBeNull()
  })
})

describe('job addresses', () => {
  it('gives one address per ad', () => {
    for (const u of [
      'https://fr.linkedin.com/jobs/view/stage-dev-at-acme-4012345678?trk=public',
      'https://www.linkedin.com/comm/jobs/view/4012345678/?trackingId=abc&midToken=x',
      'https://www.linkedin.com/jobs/search/?currentJobId=4012345678&keywords=stage'
    ])
      expect(canonicalJobUrl(u)).toBe('https://www.linkedin.com/jobs/view/4012345678')
    expect(canonicalJobUrl('https://fr.indeed.com/rc/clk?jk=ab12&from=ja')).toBe(
      'https://fr.indeed.com/viewjob?jk=ab12'
    )
    expect(canonicalJobUrl('https://jobs.lever.co/acme/1-2/?utm_source=x&lever-source=y')).toBe(
      'https://jobs.lever.co/acme/1-2'
    )
    expect(siteOf('https://fr.indeed.com/viewjob?jk=1')).toBe('indeed.com')
    expect(siteOf('https://www.jobs.example.co.uk/1')).toBe('example.co.uk')
  })
})

describe('ranking with facts', () => {
  const profile = {
    ...EMPTY_PROFILE,
    firstName: 'Sam',
    lastName: 'Example',
    email: 'sam@example.com',
    country: 'IT',
    languages: [
      { language: 'English', level: 'C1' },
      { language: 'French', level: 'B2' }
    ]
  }

  it('never sends the name or contacts with a job ad', () => {
    const text = candidateSummary(profile)
    expect(text).toContain('Lives in: Italy')
    expect(text).toContain('French (B2)')
    expect(text).not.toMatch(/Sam|Example|@/)
  })

  it('caps the score when the facts rule the job out', () => {
    const r = rankSchema.parse({ score: 90, fit: '', gaps: '', redFlags: '', facts: facts() })
    expect(capScore(r, profile)).toBe(90)
    expect(capScore({ ...r, facts: facts({ languages: ['de'] }) }, profile)).toBe(35)
    expect(capScore({ ...r, facts: facts({ openToMe: 'no' }) }, profile)).toBe(25)
  })

  it('judges ads in batches, retries skipped ads and stores the facts', async () => {
    const prompts: string[] = []
    const llm: LlmClient = {
      label: 'Claude',
      tier: 'large',
      batchSize: 10,
      concurrency: 2,
      complete: async ({ prompt }) => {
        prompts.push(prompt)
        const ids = [...prompt.matchAll(/<ad id="(\d+)">/g)].map((m) => Number(m[1]))
        const one = { score: 80, fit: 'ok', gaps: '', redFlags: '', salary: '', adLanguage: 'fr' }
        if (ids.length === 0) return JSON.stringify({ ...one, facts: facts() })
        // The model forgets the last ad of the first batch.
        return JSON.stringify({
          jobs: ids.slice(0, -1).map((id) => ({ id, ...one, facts: facts() }))
        })
      }
    }
    const jobs = Array.from({ length: 12 }, (_, i) =>
      job({
        sourceJobId: String(i),
        url: `https://example.com/${i}`,
        title: `Stage développeur ${i}`,
        company: `Acme ${i}`,
        workMode: 'remote'
      })
    )
    const source: SourceConnector = {
      id: 'x',
      name: 'x',
      homepage: '',
      kind: 'job_board',
      regions: 'global',
      applyMode: 'manual',
      credit: 'x',
      covers: () => true,
      async *search() {
        yield* jobs
      }
    }
    const repo = new Repo(
      openDatabase({ filename: ':memory:', migrationsFolder: join(__dirname, '../../drizzle') })
    )
    const t = repo.saveTarget({
      label: 'Software engineer',
      keywords: [],
      excludeKeywords: [],
      cvId: null
    })
    const service = new SearchService({ repo, connectors: () => [source], llm: () => llm })
    const f = filters({ targetIds: [t.id] })
    const run = repo.createRun(f)
    await service.run(run, f, new AbortController().signal)
    const results = repo.resultsForRun(run, RANK_PROMPT_VERSION)
    expect(results).toHaveLength(12)
    expect(results.every((r) => r.best?.score === 80)).toBe(true)
    expect(results[0]?.best?.facts?.contract).toBe('internship')
    // Two batches (10 + 2) plus one retry each for the forgotten ad.
    expect(prompts).toHaveLength(4)
    expect(repo.runFilters(run)?.languages).toEqual(['en', 'fr'])
  })
})
