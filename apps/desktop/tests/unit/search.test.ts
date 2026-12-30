import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { EMPTY_PROFILE, type Profile, type SearchFilters } from '@shared/types'
import type { LlmClient } from '../../src/main/ai/client'
import type { Embedder } from '../../src/main/ai/embed'
import type { NormalizedJob, SourceConnector } from '../../src/main/connectors/types'
import { openDatabase } from '../../src/main/db/client'
import { Repo } from '../../src/main/db/repo'
import { checkEligibility } from '../../src/main/search/eligibility'
import { plausibleForTarget } from '../../src/main/search/keywords'
import { ModelOfflineError } from '../../src/main/ai/local-server'
import { RANK_PROMPT_VERSION } from '../../src/main/prompts'
import { SearchService } from '../../src/main/search/service'

const migrationsFolder = join(__dirname, '../../drizzle')

const job = (over: Partial<NormalizedJob>): NormalizedJob => ({
  sourceId: 'a',
  sourceJobId: '1',
  url: 'https://example.com/1',
  applyUrl: '',
  company: 'Acme',
  title: 'Customer Support Agent',
  country: 'IT',
  city: 'Milan',
  workMode: 'remote',
  employmentType: 'full_time',
  postedAt: null,
  salaryText: '',
  description: 'Customer support in English and Italian.',
  atsType: 'unknown',
  applyMode: 'manual',
  ...over
})

const connector = (id: string, jobs: NormalizedJob[], delayMs = 0): SourceConnector => ({
  id,
  name: id,
  homepage: '',
  kind: 'remote_feed',
  regions: 'global',
  applyMode: 'manual',
  credit: id,
  covers: () => true,
  async *search(_q, ctx) {
    for (const j of jobs) {
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs))
      if (ctx.signal.aborted) return
      yield j
    }
  }
})

function setup(
  connectors: SourceConnector[],
  llm: LlmClient | null = null,
  embedder: Embedder | null = null
) {
  const repo = new Repo(openDatabase({ filename: ':memory:', migrationsFolder }))
  const a = repo.saveTarget({
    label: 'Customer support',
    keywords: ['support'],
    excludeKeywords: [],
    cvId: null
  })
  const b = repo.saveTarget({
    label: 'Software engineer',
    keywords: ['developer'],
    excludeKeywords: [],
    cvId: null
  })
  const service = new SearchService({
    repo,
    connectors: () => connectors,
    llm: () => llm,
    embedder: () => embedder
  })
  const filters: SearchFilters = {
    targetIds: [a.id, b.id],
    countries: ['IT', 'FR', 'BE'],
    workModes: [],
    employmentTypes: [],
    postedWithin: 'any',
    includeKeywords: [],
    excludeKeywords: []
  }
  return { repo, service, filters }
}

describe('search', () => {
  it('stores the same job from two sources once', async () => {
    const { repo, service, filters } = setup([
      connector('a', [
        job({}),
        job({ sourceJobId: '2', title: 'Junior Developer', description: 'React developer' })
      ]),
      connector('b', [job({ sourceId: 'b', sourceJobId: 'x9', url: 'https://other.example/x9' })])
    ])
    const runId = repo.createRun(filters)
    const status = await service.run(runId, filters, new AbortController().signal)
    expect(status.state).toBe('done')
    expect(status.newJobs).toBe(2)
    expect(repo.jobsForRun(runId)).toHaveLength(2)
  })

  it('blocks an 11th country', () => {
    const { service, filters } = setup([])
    const countries = ['IT', 'FR', 'BE', 'DE', 'ES', 'PT', 'NL', 'AT', 'IE', 'LU', 'SE']
    expect(() => service.start({ ...filters, countries })).toThrow(/at most 10/)
  })

  it('can be cancelled mid-run', async () => {
    const many = Array.from({ length: 50 }, (_, i) =>
      job({ sourceJobId: String(i), title: `Support ${i}`, url: `https://e.x/${i}` })
    )
    const { repo, service, filters } = setup([connector('slow', many, 20)])
    const controller = new AbortController()
    const runId = repo.createRun(filters)
    setTimeout(() => controller.abort(), 100)
    const status = await service.run(runId, filters, controller.signal)
    expect(status.state).toBe('cancelled')
    expect(repo.jobsForRun(runId).length).toBeLessThan(50)
  })

  it('ranks each job once per target and prompt version', async () => {
    let calls = 0
    const llm: LlmClient = {
      label: 'fake',
      tier: 'small',
      complete: async () => {
        calls++
        return '{"score": 77, "fit": "ok", "gaps": "", "redFlags": "", "salary": "", "adLanguage": "en"}'
      }
    }
    const { repo, service, filters } = setup([connector('a', [job({})])], llm)
    const first = repo.createRun(filters)
    await service.run(first, filters, new AbortController().signal)
    const afterFirst = calls
    expect(afterFirst).toBeGreaterThan(0)
    const second = repo.createRun(filters)
    await service.run(second, filters, new AbortController().signal)
    expect(calls).toBe(afterFirst)
    const results = repo.resultsForRun(second, RANK_PROMPT_VERSION)
    expect(results[0]?.best?.grade).toBe('B')
  })

  it('pauses ranking and resumes where it stopped', async () => {
    let calls = 0
    const llm: LlmClient = {
      label: 'fake',
      tier: 'small',
      complete: async () => {
        calls++
        await new Promise((r) => setTimeout(r, 10))
        return '{"score": 70, "fit": "ok", "gaps": "", "redFlags": "", "salary": "", "adLanguage": "en"}'
      }
    }
    const jobs = Array.from({ length: 8 }, (_, i) =>
      job({ sourceJobId: String(i), title: `Customer Support ${i}`, url: `https://e.x/p${i}` })
    )
    const { repo, service, filters } = setup([connector('a', jobs)], llm)
    service.setRankingPaused(true)
    const runId = repo.createRun(filters)
    const done = service.run(runId, filters, new AbortController().signal)
    await new Promise((r) => setTimeout(r, 400))
    const whilePaused = calls
    expect(whilePaused).toBeLessThanOrEqual(1)
    service.setRankingPaused(false)
    const status = await done
    expect(status.state).toBe('done')
    expect(calls).toBeGreaterThanOrEqual(8)
  })

  it('waits with a clear status while Ollama is off, then ranks after Retry', async () => {
    let calls = 0
    const llm: LlmClient = {
      label: 'fake',
      tier: 'small',
      complete: async () => {
        calls++
        return '{"score": 70, "fit": "ok", "gaps": "", "redFlags": "", "salary": "", "adLanguage": "en"}'
      }
    }
    const jobs = [job({ sourceJobId: '1', title: 'Customer Support', url: 'https://e.x/o1' })]
    const { repo, filters } = setup([connector('a', jobs)], llm)
    repo.saveSettings({
      ai: { provider: 'ollama', model: 'gemma4:26b', baseUrl: '', tier: 'small', temperature: 0.2 }
    })
    let up = false
    const service = new SearchService({
      repo,
      connectors: () => [connector('a', jobs)],
      llm: () => llm,
      ensureModel: async () => {
        if (!up) throw new ModelOfflineError('Ollama', 'http://127.0.0.1:11434/v1', 'notInstalled')
      }
    })
    const runId = repo.createRun(filters)
    const done = service.run(runId, filters, new AbortController().signal)
    await new Promise((r) => setTimeout(r, 300))
    expect(service.getStatus().modelOffline?.reason).toBe('notInstalled')
    expect(calls).toBe(0)
    expect(await service.retryModel()).toBe(false)
    up = true
    expect(await service.retryModel()).toBe(true)
    const status = await done
    expect(status.state).toBe('done')
    expect(status.modelOffline).toBeUndefined()
    expect(calls).toBeGreaterThan(0)
  })

  it('the embedding pre-rank keeps clearly unrelated jobs away from the model', async () => {
    const graded: string[] = []
    const llm: LlmClient = {
      label: 'fake',
      tier: 'small',
      complete: async (o) => {
        graded.push(o.prompt)
        return '{"score": 80, "fit": "ok", "gaps": "", "redFlags": "", "salary": "", "adLanguage": "en"}'
      }
    }
    // Support jobs point the same way as the target; the "Agent" job in
    // insurance sales passes the title pre-filter but points elsewhere.
    const embedder: Embedder = {
      label: 'fake-embed',
      embed: async (texts) => texts.map((t) => (/insurance/i.test(t) ? [0, 1] : [1, 0.1]))
    }
    const jobs = [
      job({ sourceJobId: '1', title: 'Customer Support Agent', url: 'https://e.x/a' }),
      job({
        sourceJobId: '2',
        title: 'Customer Support Agent (insurance sales)',
        description: 'Sell insurance policies by phone.',
        url: 'https://e.x/b'
      })
    ]
    const { repo, service, filters } = setup([connector('a', jobs)], llm, embedder)
    const runId = repo.createRun(filters)
    const status = await service.run(
      runId,
      { ...filters, targetIds: [filters.targetIds[0]!] },
      new AbortController().signal
    )
    expect(status.preRankSkipped).toBe(1)
    expect(graded.some((p) => p.includes('insurance'))).toBe(false)
    expect(graded.length).toBeGreaterThan(0)
  })

  it('ranks with the model after a keyword-only run', async () => {
    const { repo, service, filters } = setup([connector('a', [job({})])])
    await service.run(repo.createRun(filters), filters, new AbortController().signal)
    let calls = 0
    const llm: LlmClient = {
      label: 'fake',
      tier: 'small',
      complete: async () => {
        calls++
        return '{"score": 90, "fit": "ok", "gaps": "", "redFlags": "", "salary": "", "adLanguage": "en"}'
      }
    }
    const withModel = new SearchService({
      repo,
      connectors: () => [connector('a', [job({})])],
      llm: () => llm
    })
    const run = repo.createRun(filters)
    await withModel.run(run, filters, new AbortController().signal)
    expect(calls).toBeGreaterThan(0)
    expect(repo.resultsForRun(run, RANK_PROMPT_VERSION)[0]?.best?.score).toBe(90)
  })

  it('fetches the full ad once before the model ranks a short summary', async () => {
    const prompts: string[] = []
    const llm: LlmClient = {
      label: 'fake',
      tier: 'small',
      complete: async ({ prompt }) => {
        prompts.push(prompt)
        return '{"score": 80, "fit": "ok", "gaps": "", "redFlags": "", "salary": "", "adLanguage": "de"}'
      }
    }
    let detailCalls = 0
    const src: SourceConnector = {
      ...connector('ba', [job({ sourceId: 'ba', description: 'Kundendienstberater/in' })]),
      async details(id) {
        detailCalls++
        return `Full ad ${id}: customer support in German and English, ticket system.`
      }
    }
    const { repo, service, filters } = setup([src], llm)
    const run = repo.createRun(filters)
    await service.run(run, filters, new AbortController().signal)
    expect(detailCalls).toBe(1)
    expect(prompts.some((p) => p.includes('Full ad 1'))).toBe(true)
    expect(repo.jobsForRun(run)[0]?.description).toContain('ticket system')
  })
})

describe('pre-filter before the model', () => {
  const swe = { id: 1, label: 'Software engineer', keywords: [], excludeKeywords: [], cvId: null }
  const sup = { id: 2, label: 'Customer support', keywords: [], excludeKeywords: [], cvId: null }
  it('keeps related titles in several languages', () => {
    for (const title of [
      'Fullstack Developer',
      'Senior Backend Engineer (Go)',
      'Développeur React H/F',
      'Sviluppatore Java',
      'Softwareentwickler (m/w/d)',
      'iOS Engineer'
    ])
      expect(plausibleForTarget(swe, title), title).toBe(true)
    for (const title of [
      'Customer Success Manager',
      'Kundenservice Mitarbeiter',
      'Conseiller clientèle',
      'Help Desk Analyst'
    ])
      expect(plausibleForTarget(sup, title), title).toBe(true)
  })
  it('drops clearly unrelated titles', () => {
    for (const title of ['Heating Engineer', 'Antenniste', 'Product Manager', 'Elektroniker'])
      expect(plausibleForTarget(swe, title), title).toBe(false)
    expect(plausibleForTarget(sup, 'Mechanical Engineer')).toBe(false)
  })
  it('keeps every job for a target it knows nothing about', () => {
    expect(plausibleForTarget({ ...swe, label: 'Pastry chef' }, 'Heating Engineer')).toBe(true)
  })
  it('does not send unrelated jobs to the model', async () => {
    const prompts: string[] = []
    const llm: LlmClient = {
      label: 'fake',
      tier: 'small',
      complete: async ({ prompt }) => {
        prompts.push(prompt)
        return '{"score": 70, "fit": "ok", "gaps": "", "redFlags": "", "salary": "", "adLanguage": "en"}'
      }
    }
    const repo = new Repo(openDatabase({ filename: ':memory:', migrationsFolder }))
    const t = repo.saveTarget({
      label: 'Software engineer',
      keywords: [],
      excludeKeywords: [],
      cvId: null
    })
    const jobs = [
      job({ sourceJobId: '1', title: 'Fullstack Developer', description: 'TypeScript' }),
      job({ sourceJobId: '2', title: 'Heating Engineer', description: 'Boilers' })
    ]
    const service = new SearchService({
      repo,
      connectors: () => [connector('a', jobs)],
      llm: () => llm
    })
    const filters: SearchFilters = {
      targetIds: [t.id],
      countries: ['IT'],
      workModes: [],
      employmentTypes: [],
      postedWithin: 'any',
      includeKeywords: [],
      excludeKeywords: []
    }
    const run = repo.createRun(filters)
    await service.run(run, filters, new AbortController().signal)
    expect(prompts.length).toBe(1)
    expect(prompts[0]).toContain('Fullstack Developer')
    const results = repo.resultsForRun(run, RANK_PROMPT_VERSION)
    expect(results.find((r) => r.title === 'Heating Engineer')?.best).toBeTruthy()
  })
})

describe('work rights', () => {
  const profile: Profile = {
    ...EMPTY_PROFILE,
    workAuthorizations: [
      { country: 'TN', canWork: 'full' },
      { country: 'IT', canWork: 'student_part_time', hoursCap: 20 },
      { country: 'FR', canWork: 'remote_only' }
    ],
    defaultCanWork: 'remote_or_internship'
  }
  it('marks jobs he cannot legally take', () => {
    expect(
      checkEligibility(profile, { country: 'TN', workMode: 'onsite', employmentType: 'full_time' })
        .eligible
    ).toBe(true)
    expect(
      checkEligibility(profile, { country: 'IT', workMode: 'onsite', employmentType: 'full_time' })
        .eligible
    ).toBe(false)
    expect(
      checkEligibility(profile, { country: 'IT', workMode: 'onsite', employmentType: 'part_time' })
        .eligible
    ).toBe(true)
    expect(
      checkEligibility(profile, { country: 'FR', workMode: 'onsite', employmentType: 'full_time' })
        .noteKey
    ).toBe('elig.remoteOnly')
    expect(
      checkEligibility(profile, { country: 'DE', workMode: 'onsite', employmentType: 'internship' })
        .eligible
    ).toBe(true)
    expect(
      checkEligibility(profile, { country: 'DE', workMode: 'onsite', employmentType: 'full_time' })
        .eligible
    ).toBe(false)
    expect(
      checkEligibility(profile, { country: 'US', workMode: 'remote', employmentType: 'full_time' })
        .eligible
    ).toBe(true)
  })

  it('marks remote jobs that are only for residents of another country', () => {
    const remote = (city: string, description = '') =>
      checkEligibility(
        { ...profile, country: 'IT' },
        { country: 'US', workMode: 'remote', employmentType: 'full_time', city, description }
      )
    expect(remote('Remote, US').noteKey).toBe('elig.remoteResidency')
    expect(remote('Remote - Canada').eligible).toBe(false)
    expect(remote('Remote', 'Candidates must reside in the United States.').eligible).toBe(false)
    expect(remote('Remote', 'This role is US-only.').eligible).toBe(false)
    expect(remote('Remote, Worldwide').eligible).toBe(true)
    expect(remote('Remote', 'Work from anywhere in Europe.').eligible).toBe(true)
    // He lives in Italy, so an Italy-only remote job is fine.
    expect(remote('Remote, Italy').noteKey).not.toBe('elig.remoteResidency')
    // Full work rights in Tunisia.
    expect(remote('Remote - Tunisia').eligible).toBe(true)
  })
})

describe('local search words', () => {
  it('adds the country language for known roles', async () => {
    const { withLocalKeywords } = await import('../../src/main/search/keywords')
    expect(withLocalKeywords(['software engineer'], ['IT', 'FR'])).toEqual([
      'software engineer',
      'sviluppatore',
      'développeur'
    ])
    expect(withLocalKeywords(['customer support'], ['DE'])).toEqual([
      'customer support',
      'Kundenservice'
    ])
    expect(withLocalKeywords(['pastry chef'], ['IT'])).toEqual(['pastry chef'])
  })
})
