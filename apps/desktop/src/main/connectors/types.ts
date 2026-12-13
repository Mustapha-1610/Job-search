import type {
  SourceKind,
  SourceTag,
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
  /** One entry per chosen target: its search words, most common first, and feed categories. */
  titles: { terms: string[]; remotive?: string; family?: string }[]
}

/** The first `per` search words of every target, interleaved, at most `max`. */
export function topTerms(q: SearchQuery, per: number, max: number): string[] {
  const out: string[] = []
  const add = (k: string | undefined): void => {
    if (k && !out.some((x) => x.toLowerCase() === k.toLowerCase())) out.push(k)
  }
  for (let i = 0; i < per; i++) for (const t of q.titles) add(t.terms[i])
  if (q.titles.length === 0) q.keywords.forEach(add)
  return out.slice(0, max)
}

export interface ConnectorContext {
  fetchJson: <T>(url: string, init?: RequestInit) => Promise<T>
  fetchText: (url: string, init?: RequestInit) => Promise<string>
  signal: AbortSignal
  log: (msg: string) => void
  /** matchesQuery that also counts why jobs were filtered out, for the search summary. */
  keep: (job: NormalizedJob, q: SearchQuery) => boolean
}

export interface SourceConnector {
  id: string
  name: string
  homepage: string
  kind: Exclude<SourceKind, 'user'>
  regions: string[] | 'global'
  tags?: SourceTag[]
  /** Default apply mode for jobs from this source when the apply URL is not a known ATS. */
  applyMode: ApplyMode
  /** Text shown on every job card, as the source's terms require. */
  credit: string
  /** Whether this connector has anything to search for these countries. */
  covers(countries: string[]): boolean
  /** Whether the source has anything for these job targets (niche boards skip other searches). */
  relevant?(q: SearchQuery): boolean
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
    | 'greenhouse'
    | 'lever'
    | 'ashby'
    | 'smartrecruiters'
    | 'workable'
    | 'recruitee'
    | 'personio'
    | 'teamtailor'
  >
  slug: string
  countries: string[] // where they hire; "REMOTE" for remote-friendly
  sectors: string[]
  /** Open jobs per country at the last census (REMOTE for remote roles), to pick boards first. */
  counts?: Record<string, number>
}

export type { EmploymentType, WorkMode }
