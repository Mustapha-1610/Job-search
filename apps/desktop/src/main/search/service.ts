import { createHash } from 'node:crypto'
import { findTitle } from '@shared/jobTitles'
import type { Cv, Job, JobTarget, SearchFilters, SearchStatus, SourceProgress } from '@shared/types'
import { MAX_COUNTRIES } from '@shared/types'
import type { Repo } from '../db/repo'
import type { LlmClient } from '../ai/client'
import { gradeFor, rankJob } from '../ai/tasks'
import { KEYWORD_SCORE_VERSION, RANK_PROMPT_VERSION } from '../prompts'
import { boardFromUrl } from '../connectors/ats'
import { createContext } from '../connectors/registry'
import type { CompanyBoard, NormalizedJob, SearchQuery, SourceConnector } from '../connectors/types'
import { checkEligibility } from './eligibility'
import { heuristicScore, matchesTarget, plausibleForTarget, targetKeywords } from './keywords'

const DAYS: Record<SearchFilters['postedWithin'], number | null> = {
  '1d': 1,
  '3d': 3,
  '7d': 7,
  '14d': 14,
  '30d': 30,
  any: null
}

export const normalizeKey = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\((m|f|w|d|h)[/|](m|f|w|d|h)([/|](m|f|w|d|h))?\)/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

export function fingerprints(j: NormalizedJob): { fingerprint: string; altKey: string } {
  const fingerprint = createHash('sha1').update(`${j.sourceId}|${j.sourceJobId}`).digest('hex')
  const altKey = createHash('sha1')
    .update(
      `${normalizeKey(j.company)}|${normalizeKey(j.title)}|${normalizeKey(j.city || j.country)}`
    )
    .digest('hex')
  return { fingerprint, altKey }
}

export function buildQuery(filters: SearchFilters, targets: JobTarget[]): SearchQuery {
  const chosen = targets.filter((t) => filters.targetIds.includes(t.id))
  const days = DAYS[filters.postedWithin]
  return {
    ...filters,
    keywords: [...new Set([...chosen.flatMap(targetKeywords), ...filters.includeKeywords])],
    excludeKeywords: [
      ...new Set([...filters.excludeKeywords, ...chosen.flatMap((t) => t.excludeKeywords)])
    ],
    since: days ? new Date(Date.now() - days * 86_400_000) : null,
    titles: chosen.map((t) => {
      const std = findTitle(t.label)
      return {
        terms: [...new Set([...targetKeywords(t), ...filters.includeKeywords])],
        remotive: std?.remotive,
        family: std?.family
      }
    })
  }
}

export interface SearchDeps {
  repo: Repo
  connectors: () => SourceConnector[]
  llm: () => LlmClient | null
  fetchImpl?: typeof fetch
  log?: (msg: string) => void
}

const idle = (): SearchStatus => ({
  runId: null,
  state: 'idle',
  sources: [],
  newJobs: 0,
  ranked: 0,
  toRank: 0,
  message: ''
})

export class SearchService {
  private status: SearchStatus = idle()
  private controller: AbortController | null = null
  private rankPaused = false

  constructor(private readonly deps: SearchDeps) {}

  getStatus(): SearchStatus {
    return structuredClone(this.status)
  }

  cancel(): void {
    this.controller?.abort()
  }

  setRankingPaused(paused: boolean): void {
    this.rankPaused = paused
  }

  /** Starts a search in the background and returns its run id. */
  start(filters: SearchFilters): number {
    if (this.status.state === 'searching' || this.status.state === 'ranking')
      throw new Error('A search is already running')
    if (filters.countries.length > MAX_COUNTRIES)
      throw new Error(`Choose at most ${MAX_COUNTRIES} countries`)
    if (filters.countries.length === 0) throw new Error('Choose at least one country')
    const { repo } = this.deps
    const runId = repo.createRun(filters)
    this.controller = new AbortController()
    this.status = { ...idle(), runId, state: 'searching' }
    void this.run(runId, filters, this.controller.signal)
    return runId
  }

  /** Runs to completion; exposed for tests. */
  async run(runId: number, filters: SearchFilters, signal: AbortSignal): Promise<SearchStatus> {
    const { repo } = this.deps
    const targets = repo.listTargets()
    const q = buildQuery(filters, targets)
    const states = repo.sourceStates()
    const connectors = this.deps
      .connectors()
      .filter((c) => states.get(c.id)?.enabled !== false && c.covers(q.countries))
    this.status.sources = connectors.map<SourceProgress>((c) => ({
      sourceId: c.id,
      name: c.name,
      state: 'pending',
      found: 0,
      message: ''
    }))
    const learned: CompanyBoard[] = []
    const known = new Set(
      [...states.entries()].filter(([id]) => id.startsWith('learned:')).map(([id]) => id)
    )

    await Promise.all(
      connectors.map(async (c, i) => {
        const p = this.status.sources[i]!
        p.state = 'running'
        const ctx = createContext(
          signal,
          (m) => (p.message = m),
          this.deps.fetchImpl,
          (reason) => {
            p.dropped ??= {}
            p.dropped[reason] = (p.dropped[reason] ?? 0) + 1
          }
        )
        try {
          for await (const raw of c.search(q, ctx)) {
            if (signal.aborted) break
            const { fingerprint, altKey } = fingerprints(raw)
            const { isNew } = repo.upsertJob({ ...raw, fingerprint, altKey }, runId)
            p.found++
            if (isNew) this.status.newJobs++
            const board = raw.applyUrl ? boardFromUrl(raw.applyUrl) : null
            if (board && c.id !== 'boards' && !known.has(`learned:${board.ats}:${board.slug}`)) {
              known.add(`learned:${board.ats}:${board.slug}`)
              learned.push({
                company: raw.company,
                ats: board.ats as CompanyBoard['ats'],
                slug: board.slug,
                countries: [raw.country || 'REMOTE'],
                sectors: []
              })
            }
          }
          p.state = signal.aborted ? 'skipped' : 'done'
        } catch (err) {
          p.state = signal.aborted ? 'skipped' : 'failed'
          p.message = err instanceof Error ? err.message : String(err)
        }
      })
    )
    for (const b of learned) {
      if (
        ['greenhouse', 'lever', 'ashby', 'smartrecruiters', 'workable', 'recruitee'].includes(b.ats)
      ) {
        repo.setSource(`learned:${b.ats}:${b.slug}`, true, { ...b }, false)
      }
    }

    if (signal.aborted) {
      this.status.state = 'cancelled'
      repo.finishRun(runId, 'cancelled', this.status)
      return this.getStatus()
    }

    this.status.state = 'ranking'
    await this.rank(runId, filters, targets, signal)
    this.status.state = signal.aborted ? 'cancelled' : 'done'
    repo.finishRun(runId, this.status.state, this.status)
    return this.getStatus()
  }

  private async rank(
    runId: number,
    filters: SearchFilters,
    allTargets: JobTarget[],
    signal: AbortSignal
  ): Promise<void> {
    const { repo } = this.deps
    const targets = allTargets.filter((t) => filters.targetIds.includes(t.id))
    const profile = repo.getProfile()
    const llm = this.deps.llm()
    const jobs = repo.jobsForRun(runId)
    // The model only sees jobs the user can take whose title plausibly fits the
    // target; the rest get a keyword score (seconds per job saved on local models).
    const work: { jobId: number; target: JobTarget; useModel: boolean }[] = []
    for (const job of jobs) {
      const eligible = checkEligibility(profile, job).eligible
      for (const t of targets) {
        if (!matchesTarget(t, job.title, job.description) && targets.length > 1) continue
        const useModel = !!llm && eligible && plausibleForTarget(t, job.title)
        const version = useModel ? RANK_PROMPT_VERSION : KEYWORD_SCORE_VERSION
        if (repo.hasScore(job.id, t.id, version)) continue
        if (!useModel && llm && repo.hasScore(job.id, t.id, RANK_PROMPT_VERSION)) continue
        work.push({ jobId: job.id, target: t, useModel })
      }
    }
    // Keyword scores are instant, so do them first; then the model works through the rest.
    work.sort((a, b) => Number(a.useModel) - Number(b.useModel))
    this.status.toRank = work.length
    const cvs = new Map(repo.listCvs().map((c) => [c.id, c]))
    const withDetails = new Map(
      this.deps
        .connectors()
        .filter((c) => c.details)
        .map((c) => [c.id, c])
    )
    const detailed = new Set<number>()
    for (const item of work) {
      while (this.rankPaused && !signal.aborted) await new Promise((r) => setTimeout(r, 300))
      if (signal.aborted) return
      const job = jobs.find((j) => j.id === item.jobId)!
      const source = withDetails.get(job.sourceId)
      if (item.useModel && source && !detailed.has(job.id) && job.description.length < 400) {
        // Short summaries rank badly; fetch the full ad once before the model reads it.
        detailed.add(job.id)
        try {
          const ctx = createContext(signal, () => {}, this.deps.fetchImpl)
          const text = await source.details!(job.sourceJobId, ctx)
          if (text && text.length > job.description.length) {
            job.description = text
            repo.setJobDescription(job.id, text)
          }
        } catch {
          // Keep the summary; ranking still works on the title.
        }
      }
      try {
        await this.scoreJob(job, item.target, item.useModel ? llm : null, cvs, signal)
      } catch (err) {
        if (signal.aborted) return
        this.status.message = err instanceof Error ? err.message : String(err)
      }
      this.status.ranked++
    }
  }

  /** Scores one job for one target with the model, or by keywords when llm is null. */
  private async scoreJob(
    job: Job,
    target: JobTarget,
    llm: LlmClient | null,
    cvs: Map<number, Cv>,
    signal: AbortSignal
  ): Promise<void> {
    const { repo } = this.deps
    const profile = repo.getProfile()
    const settings = repo.getSettings()
    const elig = checkEligibility(profile, job)
    const base = {
      jobId: job.id,
      targetId: target.id,
      eligible: elig.eligible,
      eligibilityNote: elig.noteKey
    }
    if (llm) {
      const r = await rankJob(llm, {
        job,
        targetLabel: target.label,
        cv: target.cvId ? (cvs.get(target.cvId)?.content ?? null) : null,
        uiLanguage: settings.uiLanguage,
        signal
      })
      repo.saveScore(
        {
          ...base,
          score: Math.round(r.score),
          grade: gradeFor(r.score),
          reasons: { fit: r.fit, gaps: r.gaps, redFlags: r.redFlags },
          salaryText: r.salary || job.salaryText,
          adLanguage: r.adLanguage
        },
        RANK_PROMPT_VERSION,
        llm.label
      )
    } else {
      const score = heuristicScore(target, job.title, job.description)
      repo.saveScore(
        {
          ...base,
          score,
          grade: gradeFor(score),
          reasons: { fit: '', gaps: '', redFlags: '' },
          salaryText: job.salaryText,
          adLanguage: ''
        },
        KEYWORD_SCORE_VERSION,
        'keywords'
      )
    }
  }

  /** Ranks jobs the user added by hand against every target, right away. */
  async rankNow(jobIds: number[]): Promise<void> {
    const { repo } = this.deps
    const llm = this.deps.llm()
    const cvs = new Map(repo.listCvs().map((c) => [c.id, c]))
    const jobs = jobIds.map((id) => repo.getJob(id)).filter((j): j is Job => !!j)
    const signal = AbortSignal.timeout(10 * 60_000)
    for (const job of jobs)
      for (const target of repo.listTargets()) await this.scoreJob(job, target, llm, cvs, signal)
  }
}
