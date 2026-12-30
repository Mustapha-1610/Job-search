import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { EMPTY_PROFILE, type CvContent, type SearchFilters } from '@shared/types'
import { checkFilters } from '@shared/match'
import { createClaudeClient } from '../../src/main/ai/claude-code'
import { claudeWebConnector } from '../../src/main/connectors/claude-web'
import { parseLatexCv } from '../../src/main/cv/latex'
import { openDatabase } from '../../src/main/db/client'
import { Repo } from '../../src/main/db/repo'
import { RANK_PROMPT_VERSION } from '../../src/main/prompts'
import { SearchService } from '../../src/main/search/service'

/**
 * A real search and ranking with the signed-in `claude` program. Uses plan
 * quota, so it only runs with JF_LIVE_CLAUDE=<comma-separated round ids> (e.g.
 * "linkedin-fr,boards-fr"; see planLanes). JF_LIVE_CV points to a CvContent JSON
 * (default: the fixture CV). Writes what it found to JF_LIVE_OUT when set.
 */
const rounds = process.env.JF_LIVE_CLAUDE?.split(',').filter(Boolean) ?? []

describe.skipIf(rounds.length === 0)('Claude search and ranking, live', () => {
  it('finds, checks and grades real ads', { timeout: 20 * 60_000 }, async () => {
    const llm = createClaudeClient(
      { provider: 'claude', model: 'opus', baseUrl: '', tier: 'large', temperature: 0.3 },
      { workDir: mkdtempSync(join(tmpdir(), 'jf-live-')) }
    )
    const repo = new Repo(
      openDatabase({ filename: ':memory:', migrationsFolder: join(__dirname, '../../drizzle') })
    )
    repo.saveProfile({
      ...EMPTY_PROFILE,
      country: 'IT',
      languages: [
        { language: 'Arabic', level: 'Native' },
        { language: 'English', level: 'C1' },
        { language: 'French', level: 'B2' }
      ]
    })
    const content = process.env.JF_LIVE_CV
      ? (JSON.parse(readFileSync(process.env.JF_LIVE_CV, 'utf8')) as CvContent)
      : parseLatexCv(readFileSync(join(__dirname, '../fixtures/cv/swe.tex'), 'utf8')).content
    const cv = repo.createCv({ label: 'cv', language: 'en', format: 'pdf', source: '', content })
    const target = repo.saveTarget({
      label: 'Full-stack developer',
      keywords: [],
      excludeKeywords: [],
      cvId: cv.id
    })
    const filters: SearchFilters = {
      targetIds: [target.id],
      countries: ['FR', 'BE', 'DE', 'GB', 'US', 'REMOTE'],
      workModes: ['remote'],
      employmentTypes: ['internship'],
      postedWithin: '30d',
      includeKeywords: [],
      excludeKeywords: [],
      languages: ['en', 'fr'],
      maxExperience: 2
    }
    const source = claudeWebConnector(
      {
        llm: () => llm,
        profile: () => repo.getProfile(),
        cvs: () => repo.listCvs(),
        depth: () => 'normal'
      },
      rounds
    )
    const service = new SearchService({
      repo,
      connectors: () => [source],
      llm: () => llm,
      ensureModel: async () => {}
    })
    const run = repo.createRun(filters)
    const start = Date.now()
    const status = await service.run(run, filters, new AbortController().signal)
    const results = repo.resultsForRun(run, RANK_PROMPT_VERSION)
    if (process.env.JF_LIVE_OUT)
      writeFileSync(
        process.env.JF_LIVE_OUT,
        JSON.stringify(
          {
            seconds: Math.round((Date.now() - start) / 1000),
            status,
            results: results.map((r) => ({
              ...r,
              verdict: checkFilters(r, r.best?.facts, filters)
            }))
          },
          null,
          2
        )
      )
    expect(status.sources[0]?.state).toBe('done')
    // Ads limited to residents of another country are set aside without a model call.
    expect(results.filter((r) => r.best?.eligible).every((r) => r.best?.facts)).toBe(true)
  })
})
