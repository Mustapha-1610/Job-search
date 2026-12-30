import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { SearchFilters } from '@shared/types'
import type { LlmClient } from '../../src/main/ai/client'
import { openDatabase } from '../../src/main/db/client'
import { Repo } from '../../src/main/db/repo'
import { RANK_PROMPT_VERSION } from '../../src/main/prompts'
import { pastedToText, readPasted, splitText } from '../../src/main/search/paste'
import { SearchService } from '../../src/main/search/service'

const HTML = `<html><head><style>.x{}</style></head><body>
<ul>
 <li><a href="https://fr.linkedin.com/jobs/view/stage-dev-web-at-acme-4012345678?refId=1&trackingId=2">Stage développeur web</a><div>Acme</div><span>Lyon (Télétravail)</span></li>
 <li><a href="https://fr.linkedin.com/jobs/view/4099999999?refId=1">Alternance dev</a><div>Bravo</div></li>
</ul><a href="javascript:void(0)">Menu</a><script>evil()</script></body></html>`

const FACTS = {
  workMode: 'remote',
  contract: 'full_time',
  minYears: null,
  languages: ['en'],
  openToMe: 'yes',
  openToMeWhy: '',
  closed: false
}
const answer = (jobs: Record<string, string>[]): string => JSON.stringify({ jobs })
const llmWith = (complete: LlmClient['complete']): LlmClient => ({
  label: 'test',
  tier: 'large',
  complete
})

const repoWithTarget = (): { repo: Repo; targetId: number } => {
  const repo = new Repo(
    openDatabase({ filename: ':memory:', migrationsFolder: join(__dirname, '../../drizzle') })
  )
  const t = repo.saveTarget({
    label: 'Full-stack developer',
    keywords: [],
    excludeKeywords: [],
    cvId: null
  })
  return { repo, targetId: t.id }
}

describe('reading a copied results page', () => {
  it('keeps the text and swaps addresses for short markers', () => {
    const { text, links } = pastedToText(HTML, '')
    expect(links).toEqual([
      'https://www.linkedin.com/jobs/view/4012345678',
      'https://www.linkedin.com/jobs/view/4099999999'
    ])
    expect(text).toContain('Stage développeur web [L1]')
    expect(text).toContain('Lyon (Télétravail)')
    expect(text).not.toMatch(/evil|https?:|\.x\{/)
  })

  it('reads plain text with addresses too', () => {
    const { text, links } = pastedToText(
      '',
      'Dev intern\nhttps://jobs.lever.co/acme/1?utm_source=x'
    )
    expect(text).toBe('Dev intern\n[L1]')
    expect(links).toEqual(['https://jobs.lever.co/acme/1'])
  })

  it('splits long pages at line ends without losing text', () => {
    const lines = Array.from({ length: 900 }, (_, i) => `Line number ${i} of a long page`)
    const parts = splitText(lines.join('\n'))
    expect(parts.length).toBeGreaterThan(1)
    for (const l of lines) expect(parts.some((p) => p.includes(l))).toBe(true)
  })

  it('takes links only from the page, and drops repeats', async () => {
    const { jobs } = await readPasted(
      llmWith(async () =>
        answer([
          {
            title: 'Stage développeur web',
            company: 'Acme',
            link: 'L1',
            location: 'Lyon',
            country: 'FR',
            workMode: 'remote',
            contract: 'internship'
          },
          {
            title: 'Stage développeur web',
            company: 'Acme',
            link: 'L1',
            location: 'Lyon',
            country: 'FR'
          },
          { title: 'Alternance dev', company: 'Bravo', link: 'L2', contract: 'apprenticeship' },
          { title: 'No link here', company: 'Charlie', link: 'L99' }
        ])
      ),
      HTML,
      ''
    )
    expect(jobs.map((j) => j.title)).toEqual([
      'Stage développeur web',
      'Alternance dev',
      'No link here'
    ])
    expect(jobs[0]).toMatchObject({
      url: 'https://www.linkedin.com/jobs/view/4012345678',
      employmentType: 'internship',
      workMode: 'remote',
      applyMode: 'manual'
    })
    expect(jobs[1]?.employmentType).toBe('unknown')
    expect(jobs[2]?.url).toContain('google.com/search?q=No+link+here+Charlie')
  })
})

describe('importing into the results', () => {
  it('joins the latest search and ranks the new jobs', async () => {
    const { repo, targetId } = repoWithTarget()
    const filters = { targetIds: [targetId], countries: ['FR'] } as unknown as SearchFilters
    const run = repo.createRun(filters)
    const service = new SearchService({
      repo,
      connectors: () => [],
      llm: () =>
        llmWith(async ({ prompt }) =>
          prompt.includes('COPIED TEXT')
            ? answer([{ title: 'Stage développeur web', company: 'Acme', link: 'L1' }])
            : '{"score": 88, "fit": "ok", "gaps": "", "redFlags": "", "salary": "", "adLanguage": "fr"}'
        )
    })
    expect(await service.importPasted(HTML, '')).toEqual({ found: 1, added: 1, truncated: false })
    await expect.poll(() => repo.resultsForRun(run, RANK_PROMPT_VERSION)[0]?.best?.score).toBe(88)
    // The same page pasted again adds nothing.
    expect(await service.importPasted(HTML, '')).toEqual({ found: 1, added: 0, truncated: false })
  })

  it('works before the first search', async () => {
    const { repo } = repoWithTarget()
    const service = new SearchService({
      repo,
      connectors: () => [],
      llm: () => llmWith(async () => answer([]))
    })
    expect((await service.importPasted('', 'nothing here')).found).toBe(0)
    expect(repo.lastRunId()).toBeGreaterThan(0)
  })
})

describe('jobs applied to on the site itself', () => {
  it('are marked, and the mark can be taken back', () => {
    const { repo } = repoWithTarget()
    const id = repo.addManualJob({
      url: 'https://x.example/1',
      title: 'Dev',
      company: 'A',
      description: ''
    })
    const applied = (): boolean | undefined =>
      repo.resultsForJobIds([id], RANK_PROMPT_VERSION)[0]?.applied
    repo.markApplied(id, true)
    repo.markApplied(id, true)
    expect(applied()).toBe(true)
    expect(repo.listApplications()).toHaveLength(1)
    expect(repo.listApplications()[0]).toMatchObject({ status: 'manual_done', cvId: null })
    repo.markApplied(id, false)
    expect(applied()).toBe(false)
  })
})

describe('plan limits', () => {
  it('has the AI read only the most promising ads and tells the user', async () => {
    const { repo, targetId } = repoWithTarget()
    repo.saveSettings({ claudeSearchDepth: 'quick' })
    let read = 0
    const llm: LlmClient = {
      ...llmWith(async ({ prompt }) => {
        const ids = [...prompt.matchAll(/<ad id="(\d+)">/g)].map((m) => Number(m[1]))
        read += ids.length
        return JSON.stringify({
          jobs: ids.map((id) => ({
            id,
            score: 70,
            fit: '',
            gaps: '',
            redFlags: '',
            salary: '',
            adLanguage: 'en',
            facts: FACTS
          }))
        })
      }),
      batchSize: 10,
      concurrency: 3,
      usage: () => ({ fiveHour: 42, sevenDay: 10, resetsAt: null })
    }
    const service = new SearchService({
      repo,
      ensureModel: async () => {},
      connectors: () => [
        {
          id: 'x',
          name: 'x',
          homepage: '',
          kind: 'job_board',
          regions: 'global',
          applyMode: 'manual',
          credit: 'x',
          covers: () => true,
          async *search() {
            for (let i = 0; i < 150; i++)
              yield {
                sourceId: 'x',
                sourceJobId: String(i),
                url: `https://x.example/${i}`,
                applyUrl: '',
                company: `C${i}`,
                title: 'Full-stack developer',
                country: 'FR',
                city: '',
                workMode: 'remote' as const,
                employmentType: 'full_time' as const,
                postedAt: null,
                salaryText: '',
                description: '',
                atsType: 'unknown' as const,
                applyMode: 'manual' as const
              }
          }
        }
      ],
      llm: () => llm
    })
    const filters = {
      targetIds: [targetId],
      countries: ['FR'],
      workModes: [],
      employmentTypes: [],
      postedWithin: 'any',
      includeKeywords: [],
      excludeKeywords: []
    } as SearchFilters
    const status = await service.run(repo.createRun(filters), filters, new AbortController().signal)
    expect(read).toBe(120)
    expect(status.rankCapped).toBe(30)
    expect(status.claudeUsage?.fiveHour).toBe(42)
    expect(status.ranked).toBe(150)
  })
})
