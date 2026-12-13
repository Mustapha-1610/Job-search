// Domain types shared by the main process and the UI.

export type UiLanguage = 'en' | 'fr'
export type Theme = 'light' | 'dark' | 'system'

export type WorkMode = 'remote' | 'hybrid' | 'onsite'
export type EmploymentType = 'full_time' | 'part_time' | 'internship' | 'contract'
export type PostedWithin = '1d' | '3d' | '7d' | '14d' | '30d' | 'any'
export type ApplyMode = 'auto' | 'assisted' | 'manual'
export type AtsType =
  | 'greenhouse'
  | 'lever'
  | 'ashby'
  | 'smartrecruiters'
  | 'workable'
  | 'recruitee'
  | 'personio'
  | 'teamtailor'
  | 'workday'
  | 'linkedin'
  | 'indeed'
  | 'unknown'

export type CanWork =
  'full' | 'student_part_time' | 'remote_only' | 'internship_only' | 'remote_or_internship' | 'none'

export interface WorkAuthorization {
  country: string // ISO 3166-1 alpha-2, e.g. "IT"
  canWork: CanWork
  hoursCap?: number
}

export interface SavedAnswer {
  id: string
  question: string
  answer: string
}

export interface Profile {
  firstName: string
  lastName: string
  email: string
  phone: string
  address: string
  city: string
  country: string
  nationality: string
  links: { label: string; url: string }[]
  startDate: string // free text; "immediately" allowed
  noticePeriod: string // optional, may be empty
  salaryExpectation: string // optional, may be empty
  languages: { language: string; level: string }[]
  workAuthorizations: WorkAuthorization[]
  /** What applies to countries not listed above. */
  defaultCanWork: CanWork
  savedAnswers: SavedAnswer[]
}

export const EMPTY_PROFILE: Profile = {
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  address: '',
  city: '',
  country: '',
  nationality: '',
  links: [],
  startDate: 'immediately',
  noticePeriod: '',
  salaryExpectation: '',
  languages: [],
  workAuthorizations: [],
  defaultCanWork: 'remote_or_internship',
  savedAnswers: []
}

// ---- AI provider settings ----

export type ProviderId =
  | 'ollama'
  | 'lmstudio'
  | 'llamacpp'
  | 'openai'
  | 'anthropic'
  | 'google'
  | 'moonshot'
  | 'deepseek'
  | 'mistral'
  | 'xai'
  | 'openrouter'
  | 'custom'

export type ModelTier = 'small' | 'large'

export interface AiSettings {
  provider: ProviderId
  model: string
  baseUrl: string
  /** small = compact prompts + humanizer rule card; large = full guides. */
  tier: ModelTier
  temperature: number
}

export interface AppSettings {
  uiLanguage: UiLanguage
  theme: Theme
  reviewBeforeSend: boolean
  letterTone: 'formal' | 'neutral' | 'warm'
  letterLength: 'short' | 'standard'
  ai: AiSettings | null
  onboardingDone: boolean
  /** Check GitHub Releases for a new version at start-up (packaged builds only). */
  autoUpdate: boolean
  /** Keep crash reports on this computer so the user can attach them to a report. */
  crashReports: boolean
  /** The short first-run tour has been seen. */
  tourDone: boolean
  /**
   * Embedding model on the same local server (e.g. "embeddinggemma") that
   * pre-scores every job so the main model only grades plausible ones. Empty = off.
   */
  preRankModel: string
  /** 0 (send almost everything to the model) to 100 (only close matches). */
  preRankStrictness: number
}

export interface UpdateStatus {
  state:
    'idle' | 'devBuild' | 'checking' | 'upToDate' | 'available' | 'downloading' | 'ready' | 'error'
  version: string
  next?: string
  percent?: number
  message?: string
}

export const DEFAULT_SETTINGS: AppSettings = {
  uiLanguage: 'en',
  theme: 'system',
  reviewBeforeSend: true,
  letterTone: 'neutral',
  letterLength: 'standard',
  ai: null,
  onboardingDone: false,
  autoUpdate: true,
  crashReports: false,
  tourDone: false,
  preRankModel: '',
  preRankStrictness: 50
}

// ---- CVs ----

export type CvFormat = 'latex' | 'pdf' | 'docx' | 'text'

export interface CvBullet {
  id: string
  text: string
}

export interface CvEntry {
  id: string
  /** Heading line as written in the CV, e.g. "Software Engineer, Mindioo, Prague". */
  heading: string
  /** Date column if present. Locked: never changed by tailoring. */
  dates: string
  description: string
  bullets: CvBullet[]
}

export interface CvSection {
  id: string
  title: string
  entries: CvEntry[]
  /** Free lines such as skills lines ("Languages: ..."). */
  lines: CvBullet[]
}

export interface CvContent {
  name: string
  headerLines: string[]
  sections: CvSection[]
}

export interface CvReviewItem {
  id: string
  kind: 'fix' | 'question'
  target: string // bullet/line id or "general"
  issue: string
  suggestion: string
}

export interface CvReview {
  score: number
  summary: string
  items: CvReviewItem[]
}

export interface Cv {
  id: number
  label: string
  language: string
  format: CvFormat
  source: string // LaTeX source, or extracted text
  content: CvContent
  review: CvReview | null
  createdAt: string
}

export interface JobTarget {
  id: number
  label: string
  keywords: string[]
  excludeKeywords: string[]
  cvId: number | null
}

// ---- Jobs ----

export interface Job {
  id: number
  fingerprint: string
  sourceId: string
  sourceJobId: string
  url: string
  applyUrl: string
  company: string
  title: string
  country: string // ISO-2 or "REMOTE"
  city: string
  workMode: WorkMode | 'unknown'
  employmentType: EmploymentType | 'unknown'
  postedAt: string | null
  salaryText: string
  description: string
  atsType: AtsType
  applyMode: ApplyMode
  firstSeenAt: string
}

export interface JobScore {
  jobId: number
  targetId: number
  score: number
  grade: 'A' | 'B' | 'C' | 'D' | 'E'
  reasons: { fit: string; gaps: string; redFlags: string }
  salaryText: string
  adLanguage: string
  eligible: boolean
  eligibilityNote: string
}

export interface JobWithScore extends Job {
  scores: JobScore[]
  best: JobScore | null
  saved: boolean
  applied: boolean
  applicationStatus: ApplicationStatus | null
}

export interface SearchFilters {
  targetIds: number[]
  countries: string[] // ISO-2; "REMOTE" means worldwide remote
  workModes: WorkMode[]
  employmentTypes: EmploymentType[]
  postedWithin: PostedWithin
  includeKeywords: string[]
  excludeKeywords: string[]
}

export const MAX_COUNTRIES = 10

export interface SourceProgress {
  sourceId: string
  name: string
  state: 'pending' | 'running' | 'done' | 'failed' | 'skipped'
  found: number
  message: string
  /** Jobs the source returned that the filters removed, by filter. */
  dropped?: Partial<Record<DropReason, number>>
}

export type DropReason = 'date' | 'country' | 'workMode' | 'employment' | 'excluded' | 'keywords'

export interface SearchStatus {
  runId: number | null
  state: 'idle' | 'searching' | 'ranking' | 'done' | 'cancelled' | 'failed'
  sources: SourceProgress[]
  newJobs: number
  ranked: number
  toRank: number
  message: string
  /** Jobs the embedding pre-rank judged too far from the target for the model. */
  preRankSkipped?: number
  /** Set while ranking waits because the local model server is not running. */
  modelOffline?: {
    provider: string
    baseUrl: string
    reason: 'notInstalled' | 'noAnswer' | 'notStartable'
  }
}

// ---- Applications ----

export type ApplicationStatus =
  | 'draft'
  | 'generating'
  | 'needs_review'
  | 'approved'
  | 'submitting'
  | 'submitted'
  | 'failed'
  | 'manual_done'
  | 'interview'
  | 'offer'
  | 'rejected'

export interface CheckResult {
  id: string
  ok: boolean
  message: string
}

export interface Application {
  id: number
  jobId: number
  cvId: number | null
  targetId: number | null
  status: ApplicationStatus
  applyMode: ApplyMode
  tailoredContent: CvContent | null
  tailoredSource: string
  pdfPath: string
  coverLetter: string
  coverLetterPdfPath: string
  formAnswers: { question: string; answer: string }[]
  checks: CheckResult[]
  lintHints: string[]
  error: string
  notes: string
  createdAt: string
  submittedAt: string | null
  screenshotPath: string
}

export interface ApplicationWithJob extends Application {
  job: Job
}

export type SourceKind = 'public_service' | 'remote_feed' | 'job_board' | 'ats' | 'user'
export type SourceTag =
  | 'tech'
  | 'internships'
  | 'graduates'
  | 'startups'
  | 'design'
  | 'impact'
  | 'public_sector'
  | 'aggregator'

export interface SourceInfo {
  id: string
  name: string
  homepage: string
  kind: SourceKind
  regions: string[] | 'global'
  /** Niches the source specialises in (tech, internships, ...). */
  tags?: SourceTag[]
  applyMode: ApplyMode
  enabled: boolean
  credit: string
  /** How this source did in the last search, when it took part. */
  last?: { state: string; found: number; message: string }
}

export type PlatformVerdict = 'search_and_apply' | 'search_only' | 'manual_only' | 'not_supported'

export interface PlatformCheckResult {
  url: string
  name: string
  verdict: PlatformVerdict
  reasonKey: string
  detail: string
  canAdd: boolean
  atsType: AtsType
}
