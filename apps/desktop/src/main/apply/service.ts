import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Application, Cv, Job, JobTarget } from '@shared/types'
import type { Repo } from '../db/repo'
import type { LlmClient } from '../ai/client'
import { RANK_PROMPT_VERSION } from '../prompts'
import { compileLatex, countPdfPages } from '../cv/tectonic'
import { cvToHtml, letterToHtml, letterToLatex } from '../cv/render'
import { prepareApplication } from '../writing/pipeline'
import type { FillValues } from './filler'
import type { SubmitResult } from './browser'

export interface ApplyDeps {
  repo: Repo
  llm: () => LlmClient | null
  dataDir: string
  toolsDir: string
  htmlToPdf: (html: string) => Promise<Buffer>
  openAndFill: (opts: {
    url: string
    values: FillValues
    files: { resume: string; letter: string }
    submit: boolean
    screenshotPath: string
    title: string
  }) => Promise<SubmitResult>
  openExternal: (url: string) => void
}

export interface StartResult {
  queued: number[]
  skipped: { jobId: number; reason: 'alreadyApplied' | 'noCv' | 'notFound' }[]
}

const FINAL = new Set(['submitted', 'manual_done', 'interview', 'offer', 'rejected'])

export class ApplyService {
  private queue: number[] = []
  private running = false

  constructor(private readonly deps: ApplyDeps) {}

  /** Picks the target/CV for a job: the best-scoring target that has a CV, else the first CV. */
  private pickCv(job: Job): { cv: Cv | null; target: JobTarget | null } {
    const { repo } = this.deps
    const targets = repo.listTargets()
    const cvs = repo.listCvs()
    const scored = repo.resultsForJobIds([job.id], RANK_PROMPT_VERSION)[0]
    const ranked = [...(scored?.scores ?? [])].sort((a, b) => b.score - a.score)
    for (const s of ranked) {
      const t = targets.find((x) => x.id === s.targetId)
      const cv = t?.cvId ? cvs.find((c) => c.id === t.cvId) : undefined
      if (t && cv) return { cv, target: t }
    }
    const t = targets.find((x) => x.cvId)
    const cv = t ? cvs.find((c) => c.id === t.cvId) : cvs[0]
    return { cv: cv ?? null, target: t ?? null }
  }

  /** Creates applications for the jobs and processes them one by one. */
  start(jobIds: number[], allowDuplicate = false): StartResult {
    const { repo } = this.deps
    const result: StartResult = { queued: [], skipped: [] }
    for (const jobId of jobIds) {
      const job = repo.getJob(jobId)
      if (!job) {
        result.skipped.push({ jobId, reason: 'notFound' })
        continue
      }
      const existing = repo.applicationForJob(jobId)
      if (
        existing &&
        (FINAL.has(existing.status) ||
          ['generating', 'needs_review', 'approved', 'submitting'].includes(existing.status)) &&
        !allowDuplicate
      ) {
        result.skipped.push({ jobId, reason: 'alreadyApplied' })
        continue
      }
      const { cv, target } = this.pickCv(job)
      if (!cv) {
        result.skipped.push({ jobId, reason: 'noCv' })
        continue
      }
      if (existing) repo.deleteApplication(existing.id)
      const app = repo.createApplication({
        jobId,
        cvId: cv.id,
        targetId: target?.id ?? null,
        applyMode: job.applyMode,
        status: 'draft'
      })
      this.queue.push(app.id)
      result.queued.push(app.id)
    }
    void this.drain()
    return result
  }

  private async drain(): Promise<void> {
    if (this.running) return
    this.running = true
    try {
      for (let id = this.queue.shift(); id !== undefined; id = this.queue.shift()) {
        await this.generate(id)
        const app = this.deps.repo.getApplication(id)
        if (app?.status === 'approved') await this.submit(id)
      }
    } finally {
      this.running = false
    }
  }

  /** Runs the writing pipeline and renders PDFs. Ends in needs_review or approved. */
  async generate(appId: number): Promise<Application> {
    const { repo } = this.deps
    let app = repo.getApplication(appId)!
    const llm = this.deps.llm()
    if (!llm) return repo.updateApplication(appId, { status: 'failed', error: 'noModel' })
    const job = repo.getJob(app.jobId)!
    const cv = app.cvId ? repo.getCv(app.cvId) : null
    if (!cv) return repo.updateApplication(appId, { status: 'failed', error: 'noCv' })
    const target = repo.listTargets().find((t) => t.id === app.targetId) ?? null
    repo.updateApplication(appId, { status: 'generating', error: '' })
    try {
      const settings = repo.getSettings()
      const prepared = await prepareApplication(llm, {
        job,
        cv,
        target,
        profile: repo.getProfile(),
        settings
      })
      app = repo.updateApplication(appId, {
        tailoredContent: prepared.tailoredContent,
        tailoredSource: prepared.tailoredSource,
        coverLetter: prepared.coverLetter,
        formAnswers: prepared.formAnswers,
        checks: prepared.checks,
        lintHints: prepared.lintHints
      })
      app = await this.render(app, cv)
      const allOk = app.checks.every((c) => c.ok)
      const review = settings.reviewBeforeSend || !allOk || app.applyMode !== 'auto'
      return repo.updateApplication(appId, { status: review ? 'needs_review' : 'approved' })
    } catch (err) {
      return repo.updateApplication(appId, {
        status: 'failed',
        error: err instanceof Error ? err.message : String(err)
      })
    }
  }

  /** Renders the tailored CV and the letter to PDF (LaTeX first, HTML print as fallback). */
  async render(app: Application, baseCv: Cv): Promise<Application> {
    const { repo, dataDir, toolsDir } = this.deps
    const dir = join(dataDir, 'applications', String(app.id))
    mkdirSync(dir, { recursive: true })
    const job = repo.getJob(app.jobId)!
    const profile = repo.getProfile()
    const checks = app.checks.filter((c) => c.id !== 'pdf')
    const name = `${profile.lastName || 'CV'}_${job.company}`
      .replace(/[^\p{L}\p{N}_-]+/gu, '_')
      .slice(0, 60)
    let pdfPath = ''
    let pdfMessage = ''
    let pdfOk = true
    if (baseCv.format === 'latex' && app.tailoredSource) {
      try {
        const base = await compileLatex(toolsDir, join(dir, 'base'), 'base', baseCv.source)
        const out = await compileLatex(toolsDir, dir, `CV_${name}`, app.tailoredSource)
        pdfPath = out.pdfPath
        pdfOk = out.pages <= base.pages
        pdfMessage = `${out.pages}/${base.pages}`
      } catch (err) {
        pdfMessage = err instanceof Error ? err.message.slice(0, 300) : String(err)
        pdfOk = false
      }
    }
    if (!pdfPath && app.tailoredContent) {
      const pdf = await this.deps.htmlToPdf(cvToHtml(app.tailoredContent))
      pdfPath = join(dir, `CV_${name}.pdf`)
      writeFileSync(pdfPath, pdf)
      if (baseCv.format !== 'latex') {
        pdfOk = true
        pdfMessage = `${await countPdfPages(pdf)}`
      }
    }
    checks.push({ id: 'pdf', ok: pdfOk, message: pdfMessage })
    const date = new Date().toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    })
    let letterPath = join(dir, `Cover_letter_${name}.pdf`)
    try {
      const out = await compileLatex(
        toolsDir,
        dir,
        `Cover_letter_${name}`,
        letterToLatex(app.coverLetter, profile, profile.city, date)
      )
      letterPath = out.pdfPath
    } catch {
      writeFileSync(
        letterPath,
        await this.deps.htmlToPdf(letterToHtml(app.coverLetter, profile, profile.city, date))
      )
    }
    return repo.updateApplication(app.id, { pdfPath, coverLetterPdfPath: letterPath, checks })
  }

  /** Saves user edits from the review screen and re-renders. */
  async saveEdits(
    appId: number,
    patch: { coverLetter?: string; formAnswers?: Application['formAnswers'] }
  ): Promise<Application> {
    const { repo } = this.deps
    let app = repo.updateApplication(appId, patch)
    const cv = app.cvId ? repo.getCv(app.cvId) : null
    if (cv && patch.coverLetter !== undefined) app = await this.render(app, cv)
    return app
  }

  approve(appId: number): void {
    this.deps.repo.updateApplication(appId, { status: 'approved' })
    void this.submit(appId)
  }

  skip(appId: number): void {
    this.deps.repo.deleteApplication(appId)
  }

  regenerate(appId: number): void {
    this.queue.push(appId)
    void this.drain()
  }

  markDone(appId: number): Application {
    return this.deps.repo.updateApplication(appId, {
      status: 'manual_done',
      submittedAt: new Date().toISOString(),
      error: ''
    })
  }

  /** Submits per apply mode. Auto failures fall back to the assisted window, never silently. */
  async submit(appId: number): Promise<Application> {
    const { repo } = this.deps
    const app = repo.getApplication(appId)!
    const job = repo.getJob(app.jobId)!
    const target = job.applyUrl || job.url
    if (app.applyMode === 'manual' || !target) {
      this.deps.openExternal(job.url)
      return repo.updateApplication(appId, { status: 'submitting', error: 'manual' })
    }
    const profile = repo.getProfile()
    const link = (re: RegExp): string =>
      profile.links.find((l) => re.test(`${l.label} ${l.url}`))?.url ?? ''
    const values: FillValues = {
      firstName: profile.firstName,
      lastName: profile.lastName,
      fullName: `${profile.firstName} ${profile.lastName}`.trim(),
      email: profile.email,
      phone: profile.phone,
      city: profile.city,
      linkedin: link(/linkedin/i),
      github: link(/github/i),
      website: link(/portfolio|website|site/i),
      coverLetter: app.coverLetter,
      answers: app.formAnswers
    }
    repo.updateApplication(appId, { status: 'submitting', error: '' })
    try {
      const res = await this.deps.openAndFill({
        url: target,
        values,
        files: { resume: app.pdfPath, letter: app.coverLetterPdfPath },
        submit: app.applyMode === 'auto',
        screenshotPath: join(this.deps.dataDir, 'applications', String(appId), 'confirmation.png'),
        title: `${job.title} · ${job.company}`
      })
      if (res.submitted) {
        return repo.updateApplication(appId, {
          status: 'submitted',
          submittedAt: new Date().toISOString(),
          screenshotPath: res.screenshotPath
        })
      }
      return repo.updateApplication(appId, {
        status: 'submitting',
        error: app.applyMode === 'auto' ? `fallback:${res.reason}` : 'assisted'
      })
    } catch (err) {
      return repo.updateApplication(appId, {
        status: 'submitting',
        error: `fallback:${err instanceof Error ? err.message : String(err)}`
      })
    }
  }
}
