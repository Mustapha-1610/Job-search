import type {
  ApplyMode,
  AtsType,
  EmploymentType,
  Job,
  SearchFilters,
  WorkMode
} from '@shared/types'

export type NormalizedJob = Omit<Job, 'id' | 'fingerprint' | 'firstSeenAt'>

export interface SearchQuery extends SearchFilters {
  /** Keywords from the selected job targets plus include keywords. */
  keywords: string[]
  /** Earliest posting date wanted, or null for any. */
  since: Date | null
}

export interface ConnectorContext {
  fetchJson: <T>(url: string, init?: RequestInit) => Promise<T>
  fetchText: (url: string, init?: RequestInit) => Promise<string>
  signal: AbortSignal
  log: (msg: string) => void
}

export interface SourceConnector {
  id: string
  name: string
  homepage: string
  kind: 'public_service' | 'remote_feed' | 'ats'
  regions: string[] | 'global'
  /** Default apply mode for jobs from this source when the apply URL is not a known ATS. */
  applyMode: ApplyMode
  /** Text shown on every job card, as the source's terms require. */
  credit: string
  /** Whether this connector has anything to search for these countries. */
  covers(countries: string[]): boolean
  search(q: SearchQuery, ctx: ConnectorContext): AsyncGenerator<NormalizedJob>
  /**
   * Full ad text for sources whose search answer only has a summary. Called before
   * the model ranks the job, at most once per job; returns null when not available.
   */
  details?(sourceJobId: string, ctx: ConnectorContext): Promise<string | null>
}

export interface CompanyBoard {
  company: string
  ats: Extract<
    AtsType,
    'greenhouse' | 'lever' | 'ashby' | 'smartrecruiters' | 'workable' | 'recruitee'
  >
  slug: string
  countries: string[] // where they hire; "REMOTE" for remote-friendly
  sectors: string[]
}

export type { EmploymentType, WorkMode }
