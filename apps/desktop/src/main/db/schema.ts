import { sql } from 'drizzle-orm'
import { integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'

const now = sql`(unixepoch())`

/** Key/value store; values are JSON strings. Holds app settings. */
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull().default(now)
})

/** Single row (id = 1) with the user's profile as JSON. */
export const profile = sqliteTable('profile', {
  id: integer('id').primaryKey(),
  data: text('data').notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull().default(now)
})

export const cv = sqliteTable('cv', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  label: text('label').notNull(),
  language: text('language').notNull().default('en'),
  format: text('format').notNull(),
  source: text('source').notNull(),
  content: text('content').notNull(),
  review: text('review'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(now)
})

export const jobTarget = sqliteTable('job_target', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  label: text('label').notNull(),
  keywords: text('keywords').notNull().default('[]'),
  excludeKeywords: text('exclude_keywords').notNull().default('[]'),
  cvId: integer('cv_id').references(() => cv.id, { onDelete: 'restrict' })
})

/** Enabled/disabled state of built-in sources, and user-added sources. */
export const source = sqliteTable('source', {
  id: text('id').primaryKey(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  addedByUser: integer('added_by_user', { mode: 'boolean' }).notNull().default(false),
  config: text('config').notNull().default('{}')
})

export const searchRun = sqliteTable('search_run', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  filters: text('filters').notNull(),
  status: text('status').notNull(),
  stats: text('stats').notNull().default('{}'),
  startedAt: integer('started_at', { mode: 'timestamp' }).notNull().default(now),
  finishedAt: integer('finished_at', { mode: 'timestamp' })
})

export const job = sqliteTable(
  'job',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    fingerprint: text('fingerprint').notNull(),
    altKey: text('alt_key').notNull(),
    sourceId: text('source_id').notNull(),
    sourceJobId: text('source_job_id').notNull(),
    url: text('url').notNull(),
    applyUrl: text('apply_url').notNull(),
    company: text('company').notNull(),
    title: text('title').notNull(),
    country: text('country').notNull(),
    city: text('city').notNull().default(''),
    workMode: text('work_mode').notNull().default('unknown'),
    employmentType: text('employment_type').notNull().default('unknown'),
    postedAt: integer('posted_at', { mode: 'timestamp' }),
    salaryText: text('salary_text').notNull().default(''),
    description: text('description').notNull().default(''),
    atsType: text('ats_type').notNull().default('unknown'),
    applyMode: text('apply_mode').notNull().default('manual'),
    lastRunId: integer('last_run_id'),
    firstSeenAt: integer('first_seen_at', { mode: 'timestamp' }).notNull().default(now)
  },
  (t) => [uniqueIndex('job_fingerprint_idx').on(t.fingerprint)]
)

export const jobScore = sqliteTable(
  'job_score',
  {
    jobId: integer('job_id')
      .notNull()
      .references(() => job.id, { onDelete: 'cascade' }),
    targetId: integer('target_id')
      .notNull()
      .references(() => jobTarget.id, { onDelete: 'cascade' }),
    promptVersion: text('prompt_version').notNull(),
    score: real('score').notNull(),
    grade: text('grade').notNull(),
    reasons: text('reasons').notNull(),
    salaryText: text('salary_text').notNull().default(''),
    adLanguage: text('ad_language').notNull().default(''),
    eligible: integer('eligible', { mode: 'boolean' }).notNull().default(true),
    eligibilityNote: text('eligibility_note').notNull().default(''),
    model: text('model').notNull().default('')
  },
  (t) => [primaryKey({ columns: [t.jobId, t.targetId, t.promptVersion] })]
)

export const application = sqliteTable('application', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  jobId: integer('job_id')
    .notNull()
    .references(() => job.id, { onDelete: 'cascade' }),
  cvId: integer('cv_id'),
  targetId: integer('target_id'),
  status: text('status').notNull(),
  applyMode: text('apply_mode').notNull(),
  tailoredContent: text('tailored_content'),
  tailoredSource: text('tailored_source').notNull().default(''),
  pdfPath: text('pdf_path').notNull().default(''),
  coverLetter: text('cover_letter').notNull().default(''),
  coverLetterPdfPath: text('cover_letter_pdf_path').notNull().default(''),
  formAnswers: text('form_answers').notNull().default('[]'),
  checks: text('checks').notNull().default('[]'),
  lintHints: text('lint_hints').notNull().default('[]'),
  error: text('error').notNull().default(''),
  notes: text('notes').notNull().default(''),
  screenshotPath: text('screenshot_path').notNull().default(''),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(now),
  submittedAt: integer('submitted_at', { mode: 'timestamp' })
})

export const savedJob = sqliteTable('saved_job', {
  jobId: integer('job_id')
    .primaryKey()
    .references(() => job.id, { onDelete: 'cascade' }),
  savedAt: integer('saved_at', { mode: 'timestamp' }).notNull().default(now)
})
