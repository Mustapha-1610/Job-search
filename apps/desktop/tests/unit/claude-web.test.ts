import { describe, expect, it } from 'vitest'
import { EMPTY_PROFILE, type Cv, type SearchFilters } from '@shared/types'
import type { LlmClient, ResearchOptions, SeenPage } from '../../src/main/ai/client'
import { ModelOfflineError } from '../../src/main/ai/offline'
import {
  claudeWebConnector,
  cvSkills,
  foundToJob,
  lanePrompt,
  NEVER_OPEN,
  planLanes,
  type FoundJob
} from '../../src/main/connectors/claude-web'
import { createContext } from '../../src/main/connectors/registry'
import { CLOSED_AD, type NormalizedJob } from '../../src/main/connectors/types'
import { buildQuery } from '../../src/main/search/service'

const target = {
  id: 1,
  label: 'Full-stack developer',
  keywords: [],
  excludeKeywords: [],
  cvId: null
}
const filters = (over: Partial<SearchFilters> = {}): SearchFilters => ({
  targetIds: [1],
  countries: ['FR', 'BE', 'DE', 'US', 'REMOTE'],
  workModes: ['remote'],
  employmentTypes: ['internship'],
  postedWithin: '30d',
  includeKeywords: [],
  excludeKeywords: [],
  languages: ['en', 'fr'],
  maxExperience: 2,
  ...over
})
const query = (over: Partial<SearchFilters> = {}) => buildQuery(filters(over), [target])

const found = (over: Partial<FoundJob> = {}): FoundJob => ({
  title: 'Stage développeur full stack',
  company: 'Acme',
  url: 'https://fr.linkedin.com/jobs/view/stage-dev-chez-acme-4012345678',
  linkKind: 'posting',
  location: 'Lyon, France',
  country: 'FR',
  workMode: 'remote',
  contract: 'internship',
  posted: new Date().toISOString().slice(0, 10),
  summary: 'Stage de 6 mois, React et Node.js, full remote.',
  salary: '',
  ...over
})

const pages = (...urls: [string, string][]): Map<string, SeenPage> =>
  new Map(urls.map(([key, url]) => [key, { url, title: '' }]))

const cv = (sections: Cv['content']['sections']): Cv => ({
  id: 1,
  label: 'cv',
  language: 'en',
  format: 'pdf',
  source: '',
  content: { name: 'Sam Example', headerLines: ['sam@example.com'], sections },
  review: null,
  createdAt: ''
})

const llmWith = (research: LlmClient['research']): LlmClient => ({
  label: 'Claude',
  tier: 'large',
  complete: async () => '',
  research
})

async function collect(
  llm: LlmClient,
  logs: string[] = [],
  depth: 'quick' | 'normal' | 'deep' = 'quick'
): Promise<NormalizedJob[]> {
  const c = claudeWebConnector({
    llm: () => llm,
    profile: () => ({ ...EMPTY_PROFILE, firstName: 'Sam', lastName: 'Example', country: 'IT' }),
    cvs: () => [cv([])],
    depth: () => depth
  })
  const out: NormalizedJob[] = []
  const ctx = createContext(new AbortController().signal, (m) => logs.push(m))
  for await (const j of c.search(query(), ctx)) out.push(j)
  return out
}

describe('planning the web search', () => {
  it('covers French, European and US versions of the big sites', () => {
    const lanes = planLanes(query(), 'deep')
    const site = (id: string): string[] => lanes.find((l) => l.id === id)?.sites ?? []
    expect(lanes.map((l) => l.id).slice(0, 5)).toEqual([
      'linkedin-fr',
      'indeed-fr',
      'companies-en',
      'linkedin-intl',
      'boards-fr'
    ])
    expect(site('indeed-fr')).toEqual(['fr.indeed.com', 'be.indeed.com'])
    expect(site('indeed-intl')).toEqual(
      expect.arrayContaining(['www.indeed.com', 'de.indeed.com', 'uk.indeed.com'])
    )
    expect(site('stepstone')).toContain('stepstone.de')
    expect(site('us-boards')).toContain('glassdoor.com')
    expect(planLanes(query(), 'quick')).toHaveLength(5)
  })

  it('skips French rounds when French is not a working language', () => {
    const ids = planLanes(query({ languages: ['en'], countries: ['DE', 'US'] }), 'deep').map(
      (l) => l.id
    )
    expect(ids.some((id) => id.endsWith('-fr'))).toBe(false)
  })

  it('states the filters and the country, never the name or contacts', () => {
    const [lane] = planLanes(query(), 'quick')
    const skills = cvSkills([
      cv([
        { id: 's0', title: 'Experience', entries: [], lines: [{ id: 'a', text: 'Worked at X' }] },
        {
          id: 's1',
          title: 'Technical skills',
          entries: [],
          lines: [{ id: 'b', text: 'React, Node.js' }]
        }
      ])
    ])
    expect(skills).toBe('React, Node.js')
    const p = lanePrompt(lane!, query(), { country: 'IT', skills }, new Date('2026-12-30'))
    expect(p).toContain('Contract: internship only')
    expect(p).toContain('Work mode: remote only')
    expect(p).toContain('stage développeur télétravail')
    expect(p).toContain('require more than 2 years')
    expect(p).toContain('lives in Italy')
    expect(p).toContain('a country other than Italy (for example "Remote, US only"')
    expect(p).not.toMatch(/Sam|example\.com/)
  })
})

describe('checking what Claude returns', () => {
  it('rejects links that no search returned', () => {
    expect(foundToJob(found(), new Map())).toBeNull()
    const job = foundToJob(
      found(),
      pages([
        'https://www.linkedin.com/jobs/view/4012345678',
        'https://fr.linkedin.com/jobs/view/stage-dev-chez-acme-4012345678?trk=x'
      ])
    )
    expect(job).toMatchObject({
      url: 'https://www.linkedin.com/jobs/view/4012345678',
      employmentType: 'internship',
      workMode: 'remote',
      country: 'FR',
      applyUrl: '',
      applyMode: 'manual'
    })
  })

  it('keeps several ads named on one list page apart', () => {
    const url = 'https://fr.indeed.com/q-stage-developpeur-teletravail-emplois.html'
    const seen = pages([url, url])
    const a = foundToJob(found({ url, company: 'Acme' }), seen)
    const b = foundToJob(found({ url, company: 'Bravo' }), seen)
    expect(a?.sourceJobId).not.toBe(b?.sourceJobId)
    expect(a?.url).toBe(url)
  })
})

describe('the search itself', () => {
  const key = 'https://jobs.lever.co/acme/1-2-3'

  it('never opens LinkedIn or Indeed, applies the filters and removes invented links', async () => {
    const calls: ResearchOptions[] = []
    const logs: string[] = []
    const jobs = await collect(
      llmWith(async (o) => {
        calls.push(o)
        return {
          text: '',
          structured: {
            jobs: [
              found({ url: key }),
              found({ url: 'https://jobs.lever.co/acme/made-up' }),
              found({ url: key, title: 'Développeur full stack', contract: 'full_time' }),
              found({ url: key, title: 'Alternance développeur', contract: 'apprenticeship' })
            ]
          },
          pages: pages([key, key])
        }
      }),
      logs
    )
    expect(jobs).toHaveLength(1)
    expect(jobs[0]?.applyUrl).toBe(key)
    expect(calls).toHaveLength(5)
    expect(calls.every((c) => c.neverOpen === NEVER_OPEN)).toBe(true)
    expect(NEVER_OPEN).toEqual(expect.arrayContaining(['linkedin.com', 'indeed.com']))
    expect(logs.at(-1)).toContain('5 unverifiable links removed')
  })

  it('keeps finished rounds and says why it stopped at a plan limit', async () => {
    let n = 0
    const llm = llmWith(async () => {
      if (n++ === 0)
        return { text: '', structured: { jobs: [found({ url: key })] }, pages: pages([key, key]) }
      await new Promise((r) => setTimeout(r, 20))
      throw new ModelOfflineError('Claude', '', 'planLimit', '2026-12-31T00:10:00.000Z')
    })
    const c = claudeWebConnector({
      llm: () => llm,
      profile: () => EMPTY_PROFILE,
      cvs: () => [],
      depth: () => 'quick'
    })
    const got: NormalizedJob[] = []
    const run = async (): Promise<void> => {
      const ctx = createContext(new AbortController().signal, () => {})
      for await (const j of c.search(query(), ctx)) got.push(j)
    }
    await expect(run()).rejects.toThrow(/plan limit is reached until 2026-12-31/)
    expect(got).toHaveLength(1)
  })

  it('is skipped with models that cannot search', () => {
    const c = claudeWebConnector({
      llm: () => ({ label: 'x', tier: 'small', complete: async () => '' }),
      profile: () => EMPTY_PROFILE,
      cvs: () => [],
      depth: () => 'quick'
    })
    expect(c.covers(['FR'])).toBe(false)
  })

  it('reads the full ad on company pages only, and notices closed ones', async () => {
    const c = claudeWebConnector({
      llm: () => null,
      profile: () => EMPTY_PROFILE,
      cvs: () => [],
      depth: () => 'quick'
    })
    const asked: string[] = []
    const fake = (async (url: string) => {
      asked.push(url)
      if (url.endsWith('gone')) return new Response('', { status: 404 })
      return new Response(
        '<script type="application/ld+json">{"@type":"JobPosting","description":"<p>Full ad</p>"}</script>'
      )
    }) as unknown as typeof fetch
    const ctx = createContext(new AbortController().signal, () => {}, fake)
    expect(await c.details!(key, ctx)).toBe('Full ad')
    expect(await c.details!('https://jobs.lever.co/acme/gone', ctx)).toBe(CLOSED_AD)
    expect(await c.details!('https://www.linkedin.com/jobs/view/4012345678', ctx)).toBeNull()
    expect(await c.details!('https://fr.indeed.com/viewjob?jk=1', ctx)).toBeNull()
    expect(asked).toHaveLength(2)
  })
})
