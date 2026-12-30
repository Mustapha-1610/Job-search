import { useTranslation } from 'react-i18next'
import {
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  ExternalLink,
  Hand,
  Sparkles,
  Zap
} from 'lucide-react'
import { siteOf } from '@shared/jobUrl'
import { checkFilters, type FilterVerdict } from '@shared/match'
import type { ApplyMode, JobWithScore, SearchFilters } from '@shared/types'
import { Badge } from '../components/ui'
import { cn } from '../lib/cn'
import { countryName, languageLabel, relativeDate } from '../lib/format'
import { call, useIpc } from '../lib/api'

const PRIMARY =
  'inline-flex h-9 items-center gap-2 rounded-lg bg-accent-600 px-4 text-sm font-medium text-accent-fg hover:bg-accent-700 disabled:opacity-50'
const QUIET =
  'inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'

export function ApplyModeBadge({ mode }: { mode: ApplyMode }) {
  const { t } = useTranslation()
  if (mode === 'auto')
    return (
      <Badge tone="green" title={t('applyMode.autoHint')}>
        <Zap className="size-3" aria-hidden />
        {t('applyMode.auto')}
      </Badge>
    )
  if (mode === 'assisted')
    return (
      <Badge tone="amber" title={t('applyMode.assistedHint')}>
        <Sparkles className="size-3" aria-hidden />
        {t('applyMode.assisted')}
      </Badge>
    )
  return (
    <Badge tone="slate" title={t('applyMode.manualHint')}>
      <Hand className="size-3" aria-hidden />
      {t('applyMode.manual')}
    </Badge>
  )
}

/** True when the user turned on the features that write and send applications. */
export function useApplyInApp(): boolean {
  return useIpc('settings:get').data?.applyInApp ?? false
}

/** Says which filters an ad breaks or doesn't mention. */
export function FilterBadges({ verdict }: { verdict: FilterVerdict }) {
  const { t } = useTranslation()
  return (
    <>
      {verdict.issues.map((i) => (
        <Badge key={i} tone={verdict.verdict === 'mismatch' ? 'red' : 'amber'}>
          {t(`results.issue.${verdict.verdict}.${i}`)}
        </Badge>
      ))}
    </>
  )
}

export function GradeBadge({ job }: { job: JobWithScore }) {
  const { t } = useTranslation()
  if (!job.best) return <Badge tone="slate">{t('results.notRanked')}</Badge>
  const g = job.best.grade
  const tone =
    g === 'A' ? 'green' : g === 'B' ? 'accent' : g === 'C' ? 'blue' : g === 'D' ? 'amber' : 'red'
  return (
    <Badge tone={tone} title={t('results.scoreTitle', { score: job.best.score })}>
      {g} · {job.best.score}
    </Badge>
  )
}

export function JobCard({
  job,
  selected,
  onSelect,
  checked,
  onCheck,
  onToggleSave,
  filters
}: {
  job: JobWithScore
  selected: boolean
  onSelect: () => void
  checked?: boolean
  onCheck?: (v: boolean) => void
  onToggleSave: () => void
  /** Filters of the search these results belong to; shows what an ad breaks or leaves open. */
  filters?: Partial<SearchFilters> | null
}) {
  const { t } = useTranslation()
  const applyInApp = useApplyInApp()
  const verdict = filters ? checkFilters(job, job.best?.facts, filters) : null
  const notEligible = job.best && !job.best.eligible
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => e.key === 'Enter' && onSelect()}
      className={cn(
        'flex cursor-pointer gap-3 border-b border-slate-100 px-4 py-3 text-left transition-colors last:border-0 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50',
        selected && 'bg-accent-50/60 dark:bg-slate-800/70'
      )}
    >
      {onCheck && (
        <input
          type="checkbox"
          aria-label={t('results.select')}
          className="mt-1 size-4 accent-accent-600"
          checked={!!checked}
          disabled={job.applied}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => onCheck(e.target.checked)}
        />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <p className={cn('truncate font-medium', notEligible && 'text-slate-500')}>{job.title}</p>
          <GradeBadge job={job} />
        </div>
        <p className="truncate text-xs text-slate-600 dark:text-slate-400">
          {job.company || t('results.unknownCompany')} ·{' '}
          {[job.city, countryName(job.country)].filter(Boolean).join(', ')}
          {shownMode(job) !== 'unknown' && ` · ${t(`workMode.${shownMode(job)}`)}`}
          {` · ${sourceCredit(job)}`}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {applyInApp && <ApplyModeBadge mode={job.applyMode} />}
          {verdict && <FilterBadges verdict={verdict} />}
          {job.applied && (
            <Badge tone="blue">
              <CheckCircle2 className="size-3" aria-hidden />
              {t('results.applied')}
            </Badge>
          )}
          {notEligible && <Badge tone="red">{t('results.notEligible')}</Badge>}
          {(job.best?.salaryText || job.salaryText) && (
            <Badge tone="slate">{job.best?.salaryText || job.salaryText}</Badge>
          )}
          <span className="text-xs text-slate-500">{relativeDate(job.postedAt)}</span>
        </div>
      </div>
      <button
        type="button"
        aria-label={job.saved ? t('results.unsave') : t('results.save')}
        className="self-start rounded p-1 text-slate-400 hover:text-accent-600"
        onClick={(e) => {
          e.stopPropagation()
          onToggleSave()
        }}
      >
        {job.saved ? (
          <BookmarkCheck className="size-4 text-accent-600" />
        ) : (
          <Bookmark className="size-4" />
        )}
      </button>
    </div>
  )
}

export function JobDetail({
  job,
  onApply,
  onMarkApplied,
  applying
}: {
  job: JobWithScore
  onApply: () => void
  onMarkApplied: (applied: boolean) => void
  applying: boolean
}) {
  const { t } = useTranslation()
  const applyInApp = useApplyInApp()
  const facts = job.best?.facts
  const salary = job.best?.salaryText || job.salaryText
  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-slate-100 p-5 dark:border-slate-800">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold leading-snug">{job.title}</h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {job.company} · {[job.city, countryName(job.country)].filter(Boolean).join(', ')}
            </p>
          </div>
          <GradeBadge job={job} />
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {applyInApp && <ApplyModeBadge mode={job.applyMode} />}
          {shownMode(job) !== 'unknown' && <Badge>{t(`workMode.${shownMode(job)}`)}</Badge>}
          {shownContract(job) !== 'unknown' && (
            <Badge>{t(`employment.${shownContract(job)}`)}</Badge>
          )}
          {facts && facts.minYears !== null && facts.minYears !== undefined && (
            <Badge>{t('results.years', { count: facts.minYears })}</Badge>
          )}
          {facts && facts.languages.length > 0 && (
            <Badge>{facts.languages.map(languageLabel).join(', ')}</Badge>
          )}
          <Badge>{salary || t('results.salaryNotStated')}</Badge>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {applyInApp && (
            <button
              type="button"
              onClick={onApply}
              disabled={job.applied || applying}
              className={PRIMARY}
            >
              {job.applied ? t('results.alreadyApplied') : t('results.apply')}
            </button>
          )}
          <button
            type="button"
            onClick={() => void call('app:openExternal', job.url)}
            className={applyInApp ? QUIET : PRIMARY}
          >
            <ExternalLink className="size-4" aria-hidden />
            {t(isListPage(job) ? 'results.viewList' : 'results.viewPosting', {
              source: sourceCredit(job)
            })}
          </button>
          {!applyInApp && (
            <button type="button" onClick={() => onMarkApplied(!job.applied)} className={QUIET}>
              <CheckCircle2 className="size-4" aria-hidden />
              {t(job.applied ? 'results.unmarkApplied' : 'results.markApplied')}
            </button>
          )}
        </div>
      </div>
      <div className="scroll-thin flex-1 overflow-y-auto p-5">
        {isListPage(job) && (
          <p className="mb-4 text-sm text-amber-800 dark:text-amber-300">
            {t('results.listPageHint', { source: sourceCredit(job) })}
          </p>
        )}
        {job.best && (
          <div className="mb-5 grid gap-3 rounded-lg bg-slate-50 p-4 text-sm dark:bg-slate-800/50">
            {job.best.eligibilityNote && (
              <p
                className={cn(
                  job.best.eligible
                    ? 'text-amber-700 dark:text-amber-300'
                    : 'text-red-700 dark:text-red-300'
                )}
              >
                {t(job.best.eligibilityNote)}
              </p>
            )}
            {facts?.openToMeWhy && facts.openToMe !== 'yes' && (
              <p>
                <span className="font-medium">{t('results.whoCanApply')}: </span>
                {facts.openToMeWhy}
              </p>
            )}
            {job.best.reasons.fit && (
              <p>
                <span className="font-medium">{t('results.fit')}: </span>
                {job.best.reasons.fit}
              </p>
            )}
            {job.best.reasons.gaps && (
              <p>
                <span className="font-medium">{t('results.gaps')}: </span>
                {job.best.reasons.gaps}
              </p>
            )}
            {job.best.reasons.redFlags && (
              <p>
                <span className="font-medium">{t('results.redFlags')}: </span>
                {job.best.reasons.redFlags}
              </p>
            )}
          </div>
        )}
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
          {t('results.description')}
        </h3>
        <div className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700 dark:text-slate-300">
          {job.description || t('results.noDescription')}
        </div>
      </div>
    </div>
  )
}

const CREDITS: Record<string, string> = {
  eures: 'EURES',
  ba: 'Bundesagentur für Arbeit',
  jobtech: 'Arbetsförmedlingen',
  remotive: 'Remotive',
  himalayas: 'Himalayas',
  jobicy: 'Jobicy',
  remoteok: 'Remote OK',
  boards: 'careers page',
  manual: 'link'
}

const SITES: Record<string, string> = {
  'linkedin.com': 'LinkedIn',
  'indeed.com': 'Indeed',
  'welcometothejungle.com': 'Welcome to the Jungle',
  'hellowork.com': 'HelloWork',
  'jobteaser.com': 'JobTeaser',
  'google.com': 'Google'
}

/** Where a job comes from, as shown to the user. */
export const sourceCredit = (job: Pick<JobWithScore, 'sourceId' | 'url'>): string => {
  if (['claude-web', 'pasted', 'manual'].includes(job.sourceId)) {
    const site = siteOf(job.url)
    if (site) return SITES[site] ?? site
  }
  return CREDITS[job.sourceId] ?? job.sourceId.replace(/^user:/, '')
}

/** Claude sometimes finds an ad only by name on a page that lists several. */
const isListPage = (job: JobWithScore): boolean =>
  job.sourceId === 'claude-web' && job.sourceJobId.includes('#')

// What the AI read in the ad is more reliable than the source's own label.
const shownMode = (job: JobWithScore): JobWithScore['workMode'] => {
  const read = job.best?.facts?.workMode
  return read && read !== 'unknown' ? read : job.workMode
}
const shownContract = (job: JobWithScore): JobWithScore['employmentType'] | 'apprenticeship' => {
  const read = job.best?.facts?.contract
  return read && read !== 'unknown' ? read : job.employmentType
}
