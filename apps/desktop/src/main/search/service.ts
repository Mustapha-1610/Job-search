import { createHash } from 'node:crypto'
import { findTitle } from '@shared/jobTitles'
import type {
  AiSettings,
  ClaudeSearchDepth,
  Cv,
  Job,
  JobTarget,
  SearchFilters,
  SearchStatus,
  SourceProgress
} from '@shared/types'
import { MAX_COUNTRIES } from '@shared/types'
import type { Repo } from '../db/repo'
import type { LlmClient } from '../ai/client'
import { cosineSimilarity, thresholdFor, type Embedder } from '../ai/embed'
import { contentToText } from '../cv/latex'
import { readPasted } from './paste'
import { capScore, gradeFor, rankJobs, type RankResult } from '../ai/tasks'
import { ensureModel } from '../ai/ensure'
import { ModelOfflineError } from '../ai/offline'
import { KEYWORD_SCORE_VERSION, RANK_PROMPT_VERSION } from '../prompts'
import { boardFromUrl } from '../connectors/ats'
import { createContext } from '../connectors/registry'
import {
  CLOSED_AD,
  type CompanyBoard,
  type NormalizedJob,
  type SearchQuery,
  type SourceConnector
} from '../connectors/types'
import { checkEligibility } from './eligibility'
import { internshipOnly } from '../connectors/util'
import {
  heuristicScore,
  internKeywords,
  internPhrases,
  matchesTarget,
  plausibleForTarget,
  searchLanguages,
  targetKeywords
} from './keywords'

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
      // Without a company name, equal titles in one city are not the same job.
      `${normalizeKey(j.company) || j.sourceJobId}|${normalizeKey(j.title)}|${normalizeKey(j.city || j.country)}`
    )
    .digest('hex')
  return { fingerprint, altKey }
}

export function buildQuery(filters: SearchFilters, targets: JobTarget[]): SearchQuery {
  const chosen = targets.filter((t) => filters.targetIds.includes(t.id))
  const days = DAYS[filters.postedWithin]
  const interns = internshipOnly(filters)
  const languages = searchLanguages(filters.countries, filters.languages)
  return {
    ...filters,
    keywords: [
      ...new Set([
        ...chosen.flatMap(targetKeywords),
        ...(interns ? chosen.flatMap(internKeywords) : []),
        ...filters.includeKeywords
      ])
    ],
    excludeKeywords: [
      ...new Set([...filters.excludeKeywords, ...chosen.flatMap((t) => t.excludeKeywords)])
    ],
    since: days ? new Date(Date.now() - days * 86_400_000) : null,
    titles: chosen.map((t) => {
      const std = findTitle(t.label)
      return {
        terms: [...new Set([...targetKeywords(t), ...filters.includeKeywords])],
        ...(interns ? { intern: internPhrases(t, languages) } : {}),
        remotive: std?.remotive,
        family: std?.family
      }
    })
  }
}

/** Ads the AI reads per search on a subscription, so one wide search can't use up the plan. */
const RANK_LIMIT: Record<ClaudeSearchDepth, number> = { quick: 120, normal: 300, deep: 700 }

interface WorkItem {
  jobId: number
  target: JobTarget
  useModel: boolean
  similarity?: number
}

export interface SearchDeps {
  repo: Repo
  connectors: () => SourceConnector[]
  llm: () => LlmClient | null
  /** Starts or checks the local model server; tests replace it. */
  ensureModel?: (ai: AiSettings) => Promise<void>
  /** Optional embedding model that pre-scores jobs before the main model grades them. */
  embedder?: () => Embedder | null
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

  private goOffline(err: ModelOfflineError): void {
    this.status.modelOffline = {
      provider: err.provider,
      baseUrl: err.baseUrl,
      reason: err.reason,
      ...(err.resetsAt ? { resetsAt: err.resetsAt } : {})
    }
  }

  /** Waits until the user presses Retry, or until a reached plan limit resets. */
  private async waitForModel(signal: AbortSignal): Promise<void> {
    while (this.status.modelOffline && !signal.aborted) {
      const reset = this.status.modelOffline.resetsAt
      if (reset && Date.now() > Date.parse(reset) + 60_000) delete this.status.modelOffline
      else await new Promise((r) => setTimeout(r, 300))
    }
  }

  /**
   * Retry button while ranking waits for the model: starts or checks the local
   * server again and lets ranking continue when it answers.
   */
  async retryModel(): Promise<boolean> {
    const ai = this.deps.repo.getSettings().ai
    if (!ai) return false
    try {
      await (this.deps.ensureModel ?? ensureModel)(ai)
      delete this.status.modelOffline
      return true
    } catch (err) {
      if (err instanceof ModelOfflineError) this.goOffline(err)
      return false
    }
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
      .filter(
        (c) =>
          states.get(c.id)?.enabled !== false && c.covers(q.countries) && (c.relevant?.(q) ?? true)
      )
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
    const work: WorkItem[] = []
    for (const job of jobs) {
      const eligible = checkEligibility(profile, job).eligible
      for (const t of targets) {
        // Claude already searched by role, in any language, so titles need no keyword check.
        const chosen = job.sourceId === 'claude-web'
        if (!chosen && !matchesTarget(t, job.title, job.description) && targets.length > 1) continue
        const useModel = !!llm && eligible && (chosen || plausibleForTarget(t, job.title))
        const version = useModel ? RANK_PROMPT_VERSION : KEYWORD_SCORE_VERSION
        if (repo.hasScore(job.id, t.id, version)) continue
        if (!useModel && llm && repo.hasScore(job.id, t.id, RANK_PROMPT_VERSION)) continue
        work.push({ jobId: job.id, target: t, useModel })
      }
    }
    // Start a local model server (Ollama) before the pre-rank and the model need it.
    const ai = repo.getSettings().ai
    if (ai && work.some((w) => w.useModel)) {
      for (;;) {
        try {
          await (this.deps.ensureModel ?? ensureModel)(ai)
          break
        } catch (err) {
          if (!(err instanceof ModelOfflineError)) break
          this.goOffline(err)
          await this.waitForModel(signal)
          if (signal.aborted) return
        }
      }
    }
    await this.preRank(work, jobs, signal)
    if (llm?.usage) this.capWork(work, jobs)
    this.status.toRank = work.length
    const cvs = new Map(repo.listCvs().map((c) => [c.id, c]))
    const byId = new Map(jobs.map((j) => [j.id, j]))
    // Keyword scores are instant, so do them first; then the model works through
    // the rest, closest matches first, so a plan limit never hides the best jobs.
    for (const item of work.filter((w) => !w.useModel)) {
      this.scoreByKeywords(byId.get(item.jobId)!, item.target)
      this.status.ranked++
    }
    const queue = this.batches(
      work.filter((w) => w.useModel),
      byId,
      llm?.batchSize ?? 1
    )
    const details = new Map(
      this.deps
        .connectors()
        .filter((c) => c.details)
        .map((c) => [c.id, c])
    )
    const fetched = new Map<number, Promise<void>>()
    const worker = async (): Promise<void> => {
      for (let batch = queue.shift(); batch; batch = queue.shift()) {
        while (this.rankPaused && !signal.aborted) await new Promise((r) => setTimeout(r, 300))
        if (signal.aborted) return
        // Short summaries rank badly; fetch the full ad once before the model reads it.
        await Promise.all(
          batch.jobs.map((job) => {
            const source = details.get(job.sourceId)
            if (!source || job.description.length >= 400) return
            if (!fetched.has(job.id)) fetched.set(job.id, this.fullAd(job, source, signal))
            return fetched.get(job.id)
          })
        )
        for (;;) {
          if (signal.aborted) return
          try {
            await this.scoreBatch(batch.jobs, batch.target, llm!, cvs, signal)
          } catch (err) {
            if (signal.aborted) return
            if (err instanceof ModelOfflineError) {
              // Wait for the user to fix the model (Retry), then score this batch again.
              this.goOffline(err)
              await this.waitForModel(signal)
              continue
            }
            this.status.message = err instanceof Error ? err.message : String(err)
          }
          break
        }
        this.status.claudeUsage = llm!.usage?.() ?? null
        this.status.ranked += batch.jobs.length
      }
    }
    await Promise.all(Array.from({ length: llm?.concurrency ?? 1 }, worker))
  }

  /** Keeps the most promising ads for the model; the others get a keyword score. */
  private capWork(work: WorkItem[], jobs: Job[]): void {
    const limit = RANK_LIMIT[this.deps.repo.getSettings().claudeSearchDepth]
    const byId = new Map(jobs.map((j) => [j.id, j]))
    const rest = work
      .filter((w) => w.useModel)
      .map((w) => ({ w, n: this.promise(w, byId.get(w.jobId)!) }))
      .sort((a, b) => b.n - a.n)
      .slice(limit)
    for (const { w } of rest) w.useModel = false
    this.status.rankCapped = rest.length
  }

  /** How promising a job looks before the model reads it, 0 to 1. */
  private promise(w: WorkItem, job: Job): number {
    // What Claude found on the web already went through the request once.
    if (job.sourceId === 'claude-web' || job.sourceId === 'pasted') return 1
    return w.similarity ?? heuristicScore(w.target, job.title, job.description) / 100
  }

  /** Groups the work per target into requests of at most `size` ads, best candidates first. */
  private batches(
    work: WorkItem[],
    byId: Map<number, Job>,
    size: number
  ): { target: JobTarget; jobs: Job[] }[] {
    const sorted = work
      .map((w) => ({ w, n: this.promise(w, byId.get(w.jobId)!) }))
      .sort((a, b) => b.n - a.n)
    const out: { target: JobTarget; jobs: Job[] }[] = []
    const open = new Map<number, { target: JobTarget; jobs: Job[] }>()
    for (const { w } of sorted) {
      let batch = open.get(w.target.id)
      if (!batch || batch.jobs.length >= size) {
        batch = { target: w.target, jobs: [] }
        open.set(w.target.id, batch)
        out.push(batch)
      }
      batch.jobs.push(byId.get(w.jobId)!)
    }
    return out
  }

  private async fullAd(job: Job, source: SourceConnector, signal: AbortSignal): Promise<void> {
    try {
      const ctx = createContext(signal, () => {}, this.deps.fetchImpl)
      const text = await source.details!(job.sourceJobId, ctx)
      if (text && (text === CLOSED_AD || text.length > job.description.length)) {
        job.description = text
        this.deps.repo.setJobDescription(job.id, text)
      }
    } catch {
      // Keep the summary; ranking still works on the title.
    }
  }

  /**
   * With an embedding model set, compares every job with each target (label,
   * keywords and CV) and sends only jobs above the similarity threshold to the
   * main model. Jobs below it keep a keyword score, so nothing disappears.
   */
  private async preRank(work: WorkItem[], jobs: Job[], signal: AbortSignal): Promise<void> {
    const embedder = this.deps.embedder?.()
    const pending = work.filter((w) => w.useModel)
    if (!embedder || pending.length === 0) return
    const { repo } = this.deps
    const settings = repo.getSettings()
    const cvs = new Map(repo.listCvs().map((c) => [c.id, c]))
    const targets = [...new Map(pending.map((w) => [w.target.id, w.target])).values()]
    const jobIds = [...new Set(pending.map((w) => w.jobId))]
    const byId = new Map(jobs.map((j) => [j.id, j]))
    try {
      this.status.message = 'preRank'
      const targetText = (t: JobTarget): string => {
        const cv = t.cvId ? cvs.get(t.cvId)?.content : null
        return [t.label, t.keywords.join(', '), cv ? contentToText(cv).slice(0, 3000) : '']
          .filter(Boolean)
          .join('\n')
      }
      const jobText = (id: number): string => {
        const j = byId.get(id)!
        return `${j.title}\n${j.company}\n${j.description.slice(0, 1500)}`
      }
      const [tv, jv] = await Promise.all([
        embedder.embed(targets.map(targetText), signal),
        embedder.embed(jobIds.map(jobText), signal)
      ])
      const tIndex = new Map(targets.map((t, i) => [t.id, tv[i]!]))
      const jIndex = new Map(jobIds.map((id, i) => [id, jv[i]!]))
      const min = thresholdFor(settings.preRankStrictness)
      let skipped = 0
      for (const w of pending) {
        w.similarity = cosineSimilarity(tIndex.get(w.target.id)!, jIndex.get(w.jobId)!)
        if (w.similarity < min) {
          w.useModel = false
          skipped++
        }
      }
      this.status.preRankSkipped = skipped
      this.status.message = ''
    } catch (err) {
      // Without embeddings every plausible job goes to the model, as before.
      this.status.message = `preRankFailed: ${err instanceof Error ? err.message : String(err)}`
    }
  }

  private scoreByKeywords(job: Job, target: JobTarget): void {
    const { repo } = this.deps
    const elig = checkEligibility(repo.getProfile(), job)
    const score = heuristicScore(target, job.title, job.description)
    repo.saveScore(
      {
        jobId: job.id,
        targetId: target.id,
        eligible: elig.eligible,
        eligibilityNote: elig.noteKey,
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

  /** Lets the model judge a batch of ads for one target and stores the scores. */
  private async scoreBatch(
    jobs: Job[],
    target: JobTarget,
    llm: LlmClient,
    cvs: Map<number, Cv>,
    signal: AbortSignal
  ): Promise<void> {
    const profile = this.deps.repo.getProfile()
    const input = {
      targetLabel: target.label,
      cv: target.cvId ? (cvs.get(target.cvId)?.content ?? null) : null,
      profile,
      uiLanguage: this.deps.repo.getSettings().uiLanguage,
      signal
    }
    const results = await rankJobs(llm, { ...input, jobs })
    const missed = jobs.filter((j) => !results.has(j.id))
    if (missed.length > 0 && missed.length < jobs.length)
      for (const [id, r] of await rankJobs(llm, { ...input, jobs: missed })) results.set(id, r)
    for (const job of jobs) {
      const r = results.get(job.id)
      if (r) this.saveModelScore(job, target, r, llm.label)
    }
  }

  private saveModelScore(job: Job, target: JobTarget, r: RankResult, model: string): void {
    const { repo } = this.deps
    const profile = repo.getProfile()
    const { facts } = r
    // Work rights depend on the work mode and contract, so use what the ad really says.
    const elig = checkEligibility(profile, {
      ...job,
      ...(facts && facts.workMode !== 'unknown' ? { workMode: facts.workMode } : {}),
      ...(facts && facts.contract !== 'unknown'
        ? { employmentType: facts.contract === 'apprenticeship' ? 'part_time' : facts.contract }
        : {})
    })
    const score = capScore(r, profile)
    repo.saveScore(
      {
        jobId: job.id,
        targetId: target.id,
        eligible: elig.eligible,
        eligibilityNote: elig.noteKey,
        score,
        grade: gradeFor(score),
        reasons: { fit: r.fit, gaps: r.gaps, redFlags: r.redFlags },
        facts,
        salaryText: r.salary || job.salaryText,
        adLanguage: r.adLanguage
      },
      RANK_PROMPT_VERSION,
      model
    )
  }

  /**
   * Stores the jobs in a results page or alert email the user copied, as part of
   * the latest search, and ranks the new ones in the background.
   */
  async importPasted(
    html: string,
    text: string
  ): Promise<{ found: number; added: number; truncated: boolean }> {
    const { repo } = this.deps
    const llm = this.deps.llm()
    if (!llm) throw new Error('noModel')
    const { jobs, truncated } = await readPasted(llm, html, text)
    const runId = repo.runForAddedJobs()
    const added: number[] = []
    for (const j of jobs) {
      const { id, isNew } = repo.upsertJob({ ...j, ...fingerprints(j) }, runId)
      if (isNew) added.push(id)
    }
    void this.rankNow(added, repo.runFilters(runId)?.targetIds).catch((err: unknown) => {
      this.status.message = err instanceof Error ? err.message : String(err)
    })
    return { found: jobs.length, added: added.length, truncated }
  }

  /** Ranks jobs the user added by hand against every target (or only some), right away. */
  async rankNow(jobIds: number[], only?: number[]): Promise<void> {
    const { repo } = this.deps
    const llm = this.deps.llm()
    const cvs = new Map(repo.listCvs().map((c) => [c.id, c]))
    const jobs = jobIds.map((id) => repo.getJob(id)).filter((j): j is Job => !!j)
    const signal = AbortSignal.timeout(30 * 60_000)
    const size = llm?.batchSize ?? 1
    const targets = repo.listTargets().filter((t) => !only?.length || only.includes(t.id))
    for (const target of targets) {
      if (!llm) {
        for (const job of jobs) this.scoreByKeywords(job, target)
        continue
      }
      const chunks: Job[][] = []
      for (let i = 0; i < jobs.length; i += size) chunks.push(jobs.slice(i, i + size))
      await Promise.all(chunks.map((c) => this.scoreBatch(c, target, llm, cvs, signal)))
    }
  }
}
