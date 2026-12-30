import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import type { AppDatabase } from './client'
import * as t from './schema'
import {
  DEFAULT_SETTINGS,
  EMPTY_PROFILE,
  type AdFacts,
  type AppSettings,
  type Application,
  type ApplicationStatus,
  type ApplicationWithJob,
  type Cv,
  type CvContent,
  type CvReview,
  type Job,
  type JobScore,
  type JobTarget,
  type JobWithScore,
  type Profile,
  type SearchFilters
} from '@shared/types'

const json = <T>(value: string | null | undefined, fallback: T): T => {
  if (!value) return fallback
  try {
    return JSON.parse(value) as T
  } catch {
    return fallback
  }
}
const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null)

/** All persistence goes through this class, so handlers never write SQL. */
export class Repo {
  constructor(readonly db: AppDatabase) {}

  // ---- settings & profile ----
  getSettings(): AppSettings {
    const row = this.db.select().from(t.settings).where(eq(t.settings.key, 'app')).get()
    return { ...DEFAULT_SETTINGS, ...json<Partial<AppSettings>>(row?.value, {}) }
  }

  saveSettings(patch: Partial<AppSettings>): AppSettings {
    const next = { ...this.getSettings(), ...patch }
    const value = JSON.stringify(next)
    this.db
      .insert(t.settings)
      .values({ key: 'app', value })
      .onConflictDoUpdate({ target: t.settings.key, set: { value, updatedAt: new Date() } })
      .run()
    return next
  }

  getProfile(): Profile {
    const row = this.db.select().from(t.profile).where(eq(t.profile.id, 1)).get()
    return { ...EMPTY_PROFILE, ...json<Partial<Profile>>(row?.data, {}) }
  }

  saveProfile(p: Profile): Profile {
    const data = JSON.stringify(p)
    this.db
      .insert(t.profile)
      .values({ id: 1, data })
      .onConflictDoUpdate({ target: t.profile.id, set: { data, updatedAt: new Date() } })
      .run()
    return p
  }

  // ---- CVs ----
  private toCv(r: typeof t.cv.$inferSelect): Cv {
    return {
      id: r.id,
      label: r.label,
      language: r.language,
      format: r.format as Cv['format'],
      source: r.source,
      content: json<CvContent>(r.content, { name: '', headerLines: [], sections: [] }),
      review: json<CvReview | null>(r.review, null),
      createdAt: r.createdAt.toISOString()
    }
  }

  listCvs(): Cv[] {
    return this.db
      .select()
      .from(t.cv)
      .orderBy(t.cv.id)
      .all()
      .map((r) => this.toCv(r))
  }

  getCv(id: number): Cv | null {
    const r = this.db.select().from(t.cv).where(eq(t.cv.id, id)).get()
    return r ? this.toCv(r) : null
  }

  createCv(c: Omit<Cv, 'id' | 'createdAt' | 'review'>): Cv {
    const r = this.db
      .insert(t.cv)
      .values({
        label: c.label,
        language: c.language,
        format: c.format,
        source: c.source,
        content: JSON.stringify(c.content)
      })
      .returning()
      .get()
    return this.toCv(r)
  }

  updateCv(
    id: number,
    patch: Partial<Pick<Cv, 'label' | 'language' | 'source' | 'content' | 'review'>>
  ): Cv {
    const set: Partial<typeof t.cv.$inferInsert> = {}
    if (patch.label !== undefined) set.label = patch.label
    if (patch.language !== undefined) set.language = patch.language
    if (patch.source !== undefined) set.source = patch.source
    if (patch.content !== undefined) set.content = JSON.stringify(patch.content)
    if (patch.review !== undefined) set.review = JSON.stringify(patch.review)
    this.db.update(t.cv).set(set).where(eq(t.cv.id, id)).run()
    const cv = this.getCv(id)
    if (!cv) throw new Error('CV not found')
    return cv
  }

  /** Returns the labels of targets that block deletion, or [] when deleted. */
  deleteCv(id: number): string[] {
    const users = this.db.select().from(t.jobTarget).where(eq(t.jobTarget.cvId, id)).all()
    if (users.length > 0) return users.map((u) => u.label)
    this.db.delete(t.cv).where(eq(t.cv.id, id)).run()
    return []
  }

  // ---- job targets ----
  private toTarget(r: typeof t.jobTarget.$inferSelect): JobTarget {
    return {
      id: r.id,
      label: r.label,
      keywords: json<string[]>(r.keywords, []),
      excludeKeywords: json<string[]>(r.excludeKeywords, []),
      cvId: r.cvId
    }
  }

  listTargets(): JobTarget[] {
    return this.db
      .select()
      .from(t.jobTarget)
      .orderBy(t.jobTarget.id)
      .all()
      .map((r) => this.toTarget(r))
  }

  saveTarget(target: Omit<JobTarget, 'id'> & { id?: number }): JobTarget {
    const values = {
      label: target.label,
      keywords: JSON.stringify(target.keywords),
      excludeKeywords: JSON.stringify(target.excludeKeywords),
      cvId: target.cvId
    }
    if (target.id) {
      this.db.update(t.jobTarget).set(values).where(eq(t.jobTarget.id, target.id)).run()
      return { ...target, id: target.id }
    }
    return this.toTarget(this.db.insert(t.jobTarget).values(values).returning().get())
  }

  deleteTarget(id: number): void {
    this.db.delete(t.jobTarget).where(eq(t.jobTarget.id, id)).run()
  }

  // ---- sources ----
  sourceStates(): Map<
    string,
    { enabled: boolean; addedByUser: boolean; config: Record<string, unknown> }
  > {
    return new Map(
      this.db
        .select()
        .from(t.source)
        .all()
        .map((r) => [
          r.id,
          { enabled: r.enabled, addedByUser: r.addedByUser, config: json(r.config, {}) }
        ])
    )
  }

  setSource(
    id: string,
    enabled: boolean,
    config?: Record<string, unknown>,
    addedByUser = false
  ): void {
    const values = { id, enabled, addedByUser, config: JSON.stringify(config ?? {}) }
    const set: Partial<typeof values> = { enabled }
    if (config) set.config = values.config
    this.db.insert(t.source).values(values).onConflictDoUpdate({ target: t.source.id, set }).run()
  }

  removeSource(id: string): void {
    this.db
      .delete(t.source)
      .where(and(eq(t.source.id, id), eq(t.source.addedByUser, true)))
      .run()
  }

  // ---- search runs ----
  createRun(filters: unknown): number {
    return this.db
      .insert(t.searchRun)
      .values({ filters: JSON.stringify(filters), status: 'searching' })
      .returning({ id: t.searchRun.id })
      .get().id
  }

  finishRun(id: number, status: string, stats: unknown): void {
    this.db
      .update(t.searchRun)
      .set({ status, stats: JSON.stringify(stats), finishedAt: new Date() })
      .where(eq(t.searchRun.id, id))
      .run()
  }

  /** The run that jobs added by hand join: the latest one, or a new empty one. */
  runForAddedJobs(): number {
    const last = this.lastRunId()
    if (last) return last
    const id = this.createRun({})
    this.finishRun(id, 'done', {})
    return id
  }

  /** Records that the user applied on the site themselves, or takes that back. */
  markApplied(jobId: number, applied: boolean): void {
    const existing = this.applicationForJob(jobId)
    if (applied) {
      if (existing && !['draft', 'failed'].includes(existing.status)) return
      if (existing) this.deleteApplication(existing.id)
      const app = this.createApplication({
        jobId,
        cvId: null,
        targetId: null,
        applyMode: 'manual',
        status: 'manual_done'
      })
      this.updateApplication(app.id, { submittedAt: new Date().toISOString() })
    } else if (existing?.status === 'manual_done' && !existing.coverLetter) {
      this.deleteApplication(existing.id)
    }
  }

  /** Stats saved with the most recent finished search, or null. */
  lastRunStats(): unknown {
    const row = this.db
      .select({ stats: t.searchRun.stats })
      .from(t.searchRun)
      .orderBy(desc(t.searchRun.id))
      .limit(1)
      .get()
    return row ? json<unknown>(row.stats, null) : null
  }

  lastRunId(): number | null {
    return (
      this.db
        .select({ id: t.searchRun.id })
        .from(t.searchRun)
        .orderBy(desc(t.searchRun.id))
        .limit(1)
        .get()?.id ?? null
    )
  }

  /** Adds a job the user found on a Manual-only platform (LinkedIn, Indeed, ...). */
  addManualJob(j: {
    url: string
    title: string
    company: string
    description: string
    atsType?: Job['atsType']
    applyMode?: Job['applyMode']
  }): number {
    const fp = `manual:${j.url}`
    const existing = this.db
      .select({ id: t.job.id })
      .from(t.job)
      .where(eq(t.job.fingerprint, fp))
      .get()
    if (existing) return existing.id
    return this.db
      .insert(t.job)
      .values({
        fingerprint: fp,
        altKey: fp,
        sourceId: 'manual',
        sourceJobId: j.url,
        url: j.url,
        applyUrl: j.atsType && j.atsType !== 'unknown' ? j.url : '',
        company: j.company,
        title: j.title,
        country: '',
        description: j.description,
        applyMode: j.applyMode ?? 'manual',
        atsType: j.atsType ?? 'unknown'
      })
      .returning({ id: t.job.id })
      .get().id
  }

  runFilters(runId: number): SearchFilters | null {
    const r = this.db.select().from(t.searchRun).where(eq(t.searchRun.id, runId)).get()
    return r ? json<SearchFilters | null>(r.filters, null) : null
  }

  lastRunFilters(): unknown {
    const r = this.db.select().from(t.searchRun).orderBy(desc(t.searchRun.id)).limit(1).get()
    return r ? json(r.filters, null) : null
  }

  // ---- jobs ----
  private toJob(r: typeof t.job.$inferSelect): Job {
    return {
      id: r.id,
      fingerprint: r.fingerprint,
      sourceId: r.sourceId,
      sourceJobId: r.sourceJobId,
      url: r.url,
      applyUrl: r.applyUrl,
      company: r.company,
      title: r.title,
      country: r.country,
      city: r.city,
      workMode: r.workMode as Job['workMode'],
      employmentType: r.employmentType as Job['employmentType'],
      postedAt: iso(r.postedAt),
      salaryText: r.salaryText,
      description: r.description,
      atsType: r.atsType as Job['atsType'],
      applyMode: r.applyMode as Job['applyMode'],
      firstSeenAt: r.firstSeenAt.toISOString()
    }
  }

  /**
   * Inserts a job unless the same job is already stored (same fingerprint, or
   * same company + title + city, or same apply URL). Returns the stored id and
   * whether it is new.
   */
  upsertJob(
    j: Omit<Job, 'id' | 'firstSeenAt'> & { altKey: string },
    runId: number
  ): { id: number; isNew: boolean } {
    const existing = this.db
      .select({ id: t.job.id })
      .from(t.job)
      .where(
        sql`${t.job.fingerprint} = ${j.fingerprint} OR ${t.job.altKey} = ${j.altKey} OR (${t.job.applyUrl} != '' AND ${t.job.applyUrl} = ${j.applyUrl})`
      )
      .get()
    if (existing) {
      this.db.update(t.job).set({ lastRunId: runId }).where(eq(t.job.id, existing.id)).run()
      return { id: existing.id, isNew: false }
    }
    const row = this.db
      .insert(t.job)
      .values({
        ...j,
        postedAt: j.postedAt ? new Date(j.postedAt) : null,
        lastRunId: runId
      })
      .returning({ id: t.job.id })
      .get()
    return { id: row.id, isNew: true }
  }

  setJobDescription(id: number, description: string): void {
    this.db.update(t.job).set({ description }).where(eq(t.job.id, id)).run()
  }

  getJob(id: number): Job | null {
    const r = this.db.select().from(t.job).where(eq(t.job.id, id)).get()
    return r ? this.toJob(r) : null
  }

  jobsForRun(runId: number): Job[] {
    return this.db
      .select()
      .from(t.job)
      .where(eq(t.job.lastRunId, runId))
      .all()
      .map((r) => this.toJob(r))
  }

  private decorate(rows: (typeof t.job.$inferSelect)[], promptVersion: string): JobWithScore[] {
    if (rows.length === 0) return []
    const ids = rows.map((r) => r.id)
    const scores = this.db
      .select()
      .from(t.jobScore)
      .where(
        and(
          inArray(t.jobScore.jobId, ids),
          inArray(t.jobScore.promptVersion, [promptVersion, 'keywords-v1'])
        )
      )
      .all()
      // Prefer model scores over keyword scores for the same job and target.
      .sort(
        (a, b) =>
          (a.promptVersion === promptVersion ? 1 : 0) - (b.promptVersion === promptVersion ? 1 : 0)
      )
    const latest = new Map(scores.map((s) => [`${s.jobId}:${s.targetId}`, s]))
    const saved = new Set(
      this.db
        .select()
        .from(t.savedJob)
        .where(inArray(t.savedJob.jobId, ids))
        .all()
        .map((s) => s.jobId)
    )
    const apps = new Map(
      this.db
        .select({ jobId: t.application.jobId, status: t.application.status })
        .from(t.application)
        .where(inArray(t.application.jobId, ids))
        .all()
        .map((a) => [a.jobId, a.status as ApplicationStatus])
    )
    return rows.map((r) => {
      const js: JobScore[] = [...latest.values()]
        .filter((s) => s.jobId === r.id)
        .map((s) => {
          const { facts = null, ...reasons } = json<JobScore['reasons'] & { facts?: AdFacts }>(
            s.reasons,
            { fit: '', gaps: '', redFlags: '' }
          )
          return {
            jobId: s.jobId,
            targetId: s.targetId,
            score: s.score,
            grade: s.grade as JobScore['grade'],
            reasons,
            facts,
            salaryText: s.salaryText,
            adLanguage: s.adLanguage,
            eligible: s.eligible,
            eligibilityNote: s.eligibilityNote
          }
        })
      const best = js.reduce<JobScore | null>((b, s) => (!b || s.score > b.score ? s : b), null)
      const status = apps.get(r.id) ?? null
      return {
        ...this.toJob(r),
        scores: js,
        best,
        saved: saved.has(r.id),
        applied: status !== null && !['draft', 'failed'].includes(status),
        applicationStatus: status
      }
    })
  }

  resultsForRun(runId: number, promptVersion: string): JobWithScore[] {
    const rows = this.db.select().from(t.job).where(eq(t.job.lastRunId, runId)).all()
    return this.decorate(rows, promptVersion).sort(
      (a, b) => (b.best?.score ?? -1) - (a.best?.score ?? -1)
    )
  }

  resultsForJobIds(ids: number[], promptVersion: string): JobWithScore[] {
    if (ids.length === 0) return []
    return this.decorate(
      this.db.select().from(t.job).where(inArray(t.job.id, ids)).all(),
      promptVersion
    )
  }

  savedJobs(promptVersion: string): JobWithScore[] {
    const ids = this.db
      .select()
      .from(t.savedJob)
      .orderBy(desc(t.savedJob.savedAt))
      .all()
      .map((s) => s.jobId)
    if (ids.length === 0) return []
    const rows = this.db.select().from(t.job).where(inArray(t.job.id, ids)).all()
    return this.decorate(rows, promptVersion)
  }

  setSaved(jobId: number, saved: boolean): void {
    if (saved) this.db.insert(t.savedJob).values({ jobId }).onConflictDoNothing().run()
    else this.db.delete(t.savedJob).where(eq(t.savedJob.jobId, jobId)).run()
  }

  // ---- scores ----
  hasScore(jobId: number, targetId: number, promptVersion: string): boolean {
    return !!this.db
      .select({ j: t.jobScore.jobId })
      .from(t.jobScore)
      .where(
        and(
          eq(t.jobScore.jobId, jobId),
          eq(t.jobScore.targetId, targetId),
          eq(t.jobScore.promptVersion, promptVersion)
        )
      )
      .get()
  }

  /** Every score of a job, with the target's label. */
  scoresForJob(jobId: number): { score: number; grade: string; targetLabel: string }[] {
    return this.db
      .select({ score: t.jobScore.score, grade: t.jobScore.grade, targetLabel: t.jobTarget.label })
      .from(t.jobScore)
      .innerJoin(t.jobTarget, eq(t.jobTarget.id, t.jobScore.targetId))
      .where(eq(t.jobScore.jobId, jobId))
      .all()
  }

  saveScore(s: JobScore, promptVersion: string, model: string): void {
    const values = {
      jobId: s.jobId,
      targetId: s.targetId,
      promptVersion,
      score: s.score,
      grade: s.grade,
      // The facts live next to the reasons, so older databases need no migration.
      reasons: JSON.stringify({ ...s.reasons, ...(s.facts ? { facts: s.facts } : {}) }),
      salaryText: s.salaryText,
      adLanguage: s.adLanguage,
      eligible: s.eligible,
      eligibilityNote: s.eligibilityNote,
      model
    }
    this.db
      .insert(t.jobScore)
      .values(values)
      .onConflictDoUpdate({
        target: [t.jobScore.jobId, t.jobScore.targetId, t.jobScore.promptVersion],
        set: values
      })
      .run()
  }

  // ---- applications ----
  private toApp(r: typeof t.application.$inferSelect): Application {
    return {
      id: r.id,
      jobId: r.jobId,
      cvId: r.cvId,
      targetId: r.targetId,
      status: r.status as ApplicationStatus,
      applyMode: r.applyMode as Application['applyMode'],
      tailoredContent: json<CvContent | null>(r.tailoredContent, null),
      tailoredSource: r.tailoredSource,
      pdfPath: r.pdfPath,
      coverLetter: r.coverLetter,
      coverLetterPdfPath: r.coverLetterPdfPath,
      formAnswers: json(r.formAnswers, []),
      checks: json(r.checks, []),
      lintHints: json(r.lintHints, []),
      error: r.error,
      notes: r.notes,
      screenshotPath: r.screenshotPath,
      createdAt: r.createdAt.toISOString(),
      submittedAt: iso(r.submittedAt)
    }
  }

  applicationForJob(jobId: number): Application | null {
    const r = this.db.select().from(t.application).where(eq(t.application.jobId, jobId)).get()
    return r ? this.toApp(r) : null
  }

  getApplication(id: number): Application | null {
    const r = this.db.select().from(t.application).where(eq(t.application.id, id)).get()
    return r ? this.toApp(r) : null
  }

  createApplication(
    a: Pick<Application, 'jobId' | 'cvId' | 'targetId' | 'applyMode' | 'status'>
  ): Application {
    return this.toApp(this.db.insert(t.application).values(a).returning().get())
  }

  updateApplication(
    id: number,
    patch: Partial<Omit<Application, 'id' | 'jobId' | 'createdAt'>>
  ): Application {
    const set: Partial<typeof t.application.$inferInsert> = {}
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) continue
      if (['tailoredContent', 'formAnswers', 'checks', 'lintHints'].includes(k)) {
        ;(set as Record<string, unknown>)[k] = JSON.stringify(v)
      } else if (k === 'submittedAt') {
        set.submittedAt = v ? new Date(v as string) : null
      } else {
        ;(set as Record<string, unknown>)[k] = v
      }
    }
    this.db.update(t.application).set(set).where(eq(t.application.id, id)).run()
    const app = this.getApplication(id)
    if (!app) throw new Error('Application not found')
    return app
  }

  deleteApplication(id: number): void {
    this.db.delete(t.application).where(eq(t.application.id, id)).run()
  }

  listApplications(): ApplicationWithJob[] {
    const rows = this.db
      .select()
      .from(t.application)
      .innerJoin(t.job, eq(t.application.jobId, t.job.id))
      .orderBy(desc(t.application.createdAt), desc(t.application.id))
      .all()
    return rows.map((r) => ({ ...this.toApp(r.application), job: this.toJob(r.job) }))
  }
}
