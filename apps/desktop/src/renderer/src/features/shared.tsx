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
import type { ApplyMode, JobWithScore } from '@shared/types'
import { Badge } from '../components/ui'
import { cn } from '../lib/cn'
import { countryName, relativeDate } from '../lib/format'
import { call } from '../lib/api'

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
  onToggleSave
}: {
  job: JobWithScore
  selected: boolean
  onSelect: () => void
  checked?: boolean
  onCheck?: (v: boolean) => void
  onToggleSave: () => void
}) {
  const { t } = useTranslation()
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
          {job.workMode !== 'unknown' && ` · ${t(`workMode.${job.workMode}`)}`}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <ApplyModeBadge mode={job.applyMode} />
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
  applying
}: {
  job: JobWithScore
  onApply: () => void
  applying: boolean
}) {
  const { t } = useTranslation()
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
          <ApplyModeBadge mode={job.applyMode} />
          {job.workMode !== 'unknown' && <Badge>{t(`workMode.${job.workMode}`)}</Badge>}
          {job.employmentType !== 'unknown' && (
            <Badge>{t(`employment.${job.employmentType}`)}</Badge>
          )}
          <Badge>{salary || t('results.salaryNotStated')}</Badge>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onApply}
            disabled={job.applied || applying}
            className="inline-flex h-9 items-center gap-2 rounded-lg bg-accent-600 px-4 text-sm font-medium text-accent-fg hover:bg-accent-700 disabled:opacity-50"
          >
            {job.applied ? t('results.alreadyApplied') : t('results.apply')}
          </button>
          <button
            type="button"
            onClick={() => void call('app:openExternal', job.url)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <ExternalLink className="size-4" aria-hidden />
            {t('results.viewPosting', { source: sourceCredit(job.sourceId) })}
          </button>
        </div>
      </div>
      <div className="scroll-thin flex-1 overflow-y-auto p-5">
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
export const sourceCredit = (id: string): string => CREDITS[id] ?? id.replace(/^user:/, '')
