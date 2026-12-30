import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, CircleAlert, Loader2, Pause, Play, Search, X } from 'lucide-react'
import { ALL_COUNTRIES, REGIONS } from '@shared/countries'
import { AD_LANGUAGES, languageCode } from '@shared/languages'
import {
  MAX_COUNTRIES,
  type DropReason,
  type EmploymentType,
  type PostedWithin,
  type SearchFilters,
  type SearchStatus,
  type WorkMode
} from '@shared/types'
import { Alert, Button, Card, CardHeader, Chip, Field, PageHeader, Select } from '../components/ui'
import { Combobox, TagPicker } from '../components/pickers'
import { EXCLUDE_OPTIONS, SKILL_OPTIONS } from '../lib/lists'
import { call, useIpc } from '../lib/api'
import { countryName, languageLabel } from '../lib/format'
import { useNav } from '../lib/nav'

const WORK_MODES: WorkMode[] = ['remote', 'hybrid', 'onsite']
const TYPES: EmploymentType[] = ['full_time', 'part_time', 'internship', 'contract']
const POSTED: PostedWithin[] = ['1d', '3d', '7d', '14d', '30d', 'any']

const EMPTY: SearchFilters = {
  targetIds: [],
  countries: [],
  workModes: [],
  employmentTypes: [],
  postedWithin: '7d',
  includeKeywords: [],
  excludeKeywords: []
}

const toggle = <T,>(list: T[], v: T): T[] =>
  list.includes(v) ? list.filter((x) => x !== v) : [...list, v]

export function SearchPage() {
  const { t } = useTranslation()
  const go = useNav((s) => s.go)
  const qc = useQueryClient()
  const targets = useIpc('targets:list')
  const last = useIpc('search:lastFilters')
  const [edited, setFilters] = useState<SearchFilters | null>(null)
  const settings = useIpc('settings:get')
  const profile = useIpc('profile:get')
  // Until the user picks, search in the languages on their profile.
  const spoken = (profile.data?.languages ?? [])
    .map((l) => languageCode(l.language))
    .filter((c): c is string => !!c)
  const filters: SearchFilters = edited ?? {
    ...EMPTY,
    languages: spoken,
    ...(last.data ?? {})
  }
  const languageChoices = [...new Set([...AD_LANGUAGES, ...(filters.languages ?? [])])]
  const [error, setError] = useState('')
  const [region, setRegion] = useState<string>('europe')
  const status = useIpc('search:status', undefined, {
    refetchInterval: (q) =>
      q.state.data && ['searching', 'ranking'].includes(q.state.data.state) ? 800 : false
  })
  const running = !!status.data && ['searching', 'ranking'].includes(status.data.state)

  useEffect(() => {
    if (status.data?.state === 'done') void qc.invalidateQueries({ queryKey: ['search:results'] })
  }, [status.data?.state, qc])

  const set = (patch: Partial<SearchFilters>): void => setFilters({ ...filters, ...patch })
  const tooMany = filters.countries.length >= MAX_COUNTRIES
  const en = new Intl.DisplayNames(['en'], { type: 'region' })
  const countryOptions = ALL_COUNTRIES.map((c) => ({
    value: c,
    label: countryName(c),
    keywords: c === 'REMOTE' ? ['remote', 'worldwide'] : [c, en.of(c) ?? '']
  }))

  const start = async (): Promise<void> => {
    setError('')
    try {
      await call('search:start', filters)
      void status.refetch()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const canStart = filters.targetIds.length > 0 && filters.countries.length > 0 && !running

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title={t('search.title')} description={t('search.subtitle')} />
      <div className="grid grid-cols-1 gap-5">
        <Card>
          <CardHeader title={t('search.targets')} description={t('search.targetsHint')} />
          <div className="flex flex-wrap gap-2 p-5">
            {targets.data?.length === 0 && (
              <p className="text-sm text-slate-500">
                {t('search.noTargets')}{' '}
                <button
                  className="font-medium text-accent-600 underline"
                  onClick={() => go('profile')}
                >
                  {t('search.goToProfile')}
                </button>
              </p>
            )}
            {targets.data?.map((tg) => (
              <Chip
                key={tg.id}
                active={filters.targetIds.includes(tg.id)}
                onClick={() => set({ targetIds: toggle(filters.targetIds, tg.id) })}
              >
                {tg.label}
              </Chip>
            ))}
          </div>
        </Card>

        <Card>
          <CardHeader
            title={t('search.countries', { count: filters.countries.length, max: MAX_COUNTRIES })}
            description={t('search.countriesHint')}
            actions={
              filters.countries.length > 0 && (
                <Button size="sm" variant="ghost" onClick={() => set({ countries: [] })}>
                  {t('common.clear')}
                </Button>
              )
            }
          />
          <div className="grid grid-cols-1 gap-4 p-5">
            {filters.countries.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {filters.countries.map((c) => (
                  <Chip
                    key={c}
                    active
                    onClick={() => set({ countries: toggle(filters.countries, c) })}
                  >
                    {countryName(c)} ×
                  </Chip>
                ))}
              </div>
            )}
            <Combobox
              className="max-w-sm"
              ariaLabel={t('search.addCountry')}
              placeholder={t('search.addCountry')}
              value=""
              options={countryOptions}
              onChange={(c) => {
                if (!filters.countries.includes(c) && !tooMany)
                  set({ countries: [...filters.countries, c] })
              }}
            />
            <div className="flex flex-wrap gap-1">
              {REGIONS.map((r) => (
                <button
                  key={r.id}
                  onClick={() => setRegion(r.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium ${region === r.id ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'}`}
                >
                  {t(`region.${r.id}`)}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              {REGIONS.find((r) => r.id === region)!.countries.map((c) => (
                <Chip
                  key={c}
                  active={filters.countries.includes(c)}
                  disabled={tooMany && !filters.countries.includes(c)}
                  onClick={() => set({ countries: toggle(filters.countries, c) })}
                >
                  {countryName(c)}
                </Chip>
              ))}
            </div>
            {tooMany && (
              <Alert tone="blue">{t('search.maxCountries', { max: MAX_COUNTRIES })}</Alert>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title={t('search.filters')} />
          <div className="grid grid-cols-1 gap-5 p-5 md:grid-cols-2">
            <Field label={t('search.workMode')} hint={t('search.anyIfEmpty')}>
              <div className="flex flex-wrap gap-2">
                {WORK_MODES.map((m) => (
                  <Chip
                    key={m}
                    active={filters.workModes.includes(m)}
                    onClick={() => set({ workModes: toggle(filters.workModes, m) })}
                  >
                    {t(`workMode.${m}`)}
                  </Chip>
                ))}
              </div>
            </Field>
            <Field label={t('search.employmentType')} hint={t('search.anyIfEmpty')}>
              <div className="flex flex-wrap gap-2">
                {TYPES.map((m) => (
                  <Chip
                    key={m}
                    active={filters.employmentTypes.includes(m)}
                    onClick={() => set({ employmentTypes: toggle(filters.employmentTypes, m) })}
                  >
                    {t(`employment.${m}`)}
                  </Chip>
                ))}
              </div>
            </Field>
            <Field label={t('search.languages')} hint={t('search.languagesHint')}>
              <div className="flex flex-wrap gap-2">
                {languageChoices.map((l) => (
                  <Chip
                    key={l}
                    active={filters.languages?.includes(l) ?? false}
                    onClick={() => set({ languages: toggle(filters.languages ?? [], l) })}
                  >
                    {languageLabel(l)}
                  </Chip>
                ))}
              </div>
            </Field>
            <Field label={t('search.experience')} hint={t('search.experienceHint')}>
              <Select
                value={String(filters.maxExperience ?? '')}
                onChange={(e) =>
                  set({ maxExperience: e.target.value === '' ? null : Number(e.target.value) })
                }
              >
                <option value="">{t('search.experienceAny')}</option>
                {[0, 1, 2, 3, 5].map((n) => (
                  <option key={n} value={n}>
                    {t('search.experienceMax', { count: n })}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('search.postedWithin')}>
              <div className="flex flex-wrap gap-2">
                {POSTED.map((p) => (
                  <Chip
                    key={p}
                    active={filters.postedWithin === p}
                    onClick={() => set({ postedWithin: p })}
                  >
                    {t(`posted.${p}`)}
                  </Chip>
                ))}
              </div>
            </Field>
            <div className="grid grid-cols-1 gap-4">
              <Field label={t('search.include')}>
                <TagPicker
                  value={filters.includeKeywords}
                  suggestions={SKILL_OPTIONS}
                  onChange={(v) => set({ includeKeywords: v })}
                  placeholder={t('search.keywordPlaceholder')}
                />
              </Field>
              <Field label={t('search.exclude')}>
                <TagPicker
                  value={filters.excludeKeywords}
                  suggestions={EXCLUDE_OPTIONS}
                  onChange={(v) => set({ excludeKeywords: v })}
                  placeholder={t('search.excludePlaceholder')}
                />
              </Field>
            </div>
          </div>
        </Card>

        {settings.data && settings.data.ai?.provider !== 'claude' && (
          <Alert tone="blue">
            <span>{t('search.claudeHint')} </span>
            <button className="font-medium underline" onClick={() => go('settings')}>
              {t('search.openSettings')}
            </button>
          </Alert>
        )}

        {error && <Alert tone="red">{error}</Alert>}

        <div className="flex items-center justify-end gap-3">
          {!canStart && !running && (
            <span className="text-xs text-slate-500">{t('search.needTargetsAndCountries')}</span>
          )}
          {running ? (
            <Button variant="danger" onClick={() => void call('search:cancel')}>
              <X className="size-4" aria-hidden />
              {t('search.cancel')}
            </Button>
          ) : (
            <Button variant="primary" disabled={!canStart} onClick={() => void start()}>
              <Search className="size-4" aria-hidden />
              {t('search.start')}
            </Button>
          )}
        </div>

        {status.data && status.data.state !== 'idle' && <SearchProgress />}
      </div>
    </div>
  )
}

export function SearchProgress() {
  const { t } = useTranslation()
  const go = useNav((s) => s.go)
  const [paused, setPaused] = useState(false)
  const status = useIpc('search:status', undefined, {
    refetchInterval: (q) =>
      q.state.data && ['searching', 'ranking'].includes(q.state.data.state) ? 800 : false
  })
  const s = status.data
  if (!s) return null
  const total = s.sources.reduce((n, x) => n + x.found, 0)
  const dropped: Partial<Record<DropReason, number>> = {}
  for (const src of s.sources)
    for (const [k, v] of Object.entries(src.dropped ?? {}))
      dropped[k as DropReason] = (dropped[k as DropReason] ?? 0) + (v ?? 0)
  const droppedList = (Object.entries(dropped) as [DropReason, number][])
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1])
  const droppedTotal = droppedList.reduce((n, [, v]) => n + v, 0)
  const finished = !['searching', 'pending'].includes(s.state)
  return (
    <Card>
      <CardHeader
        title={t(`search.state.${s.state}`)}
        description={t('search.foundTotal', { count: total, fresh: s.newJobs })}
        actions={
          <>
            {s.state === 'ranking' && (
              <Button
                size="sm"
                onClick={() => {
                  void call('search:pauseRanking', !paused)
                  setPaused(!paused)
                }}
              >
                {paused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
                {paused ? t('search.resume') : t('search.pause')}
              </Button>
            )}
            {(s.state === 'done' || s.state === 'ranking' || s.state === 'cancelled') && (
              <Button size="sm" variant="primary" onClick={() => go('results')}>
                {t('search.seeResults')}
              </Button>
            )}
          </>
        }
      />
      <div className="grid grid-cols-1 gap-2 p-5">
        {s.sources.map((src) => (
          <div key={src.sourceId} className="flex items-center gap-3 text-sm">
            {src.state === 'running' || src.state === 'pending' ? (
              <Loader2 className="size-4 animate-spin text-slate-400" aria-hidden />
            ) : src.state === 'failed' ? (
              <CircleAlert className="size-4 text-red-500" aria-hidden />
            ) : (
              <CheckCircle2 className="size-4 text-emerald-500" aria-hidden />
            )}
            <span className="flex-1">{src.name}</span>
            <span className="text-xs text-slate-500">
              {t('search.jobsCount', { count: src.found })}
            </span>
            {src.message && (
              <span className="max-w-xs truncate text-xs text-slate-500" title={src.message}>
                {src.message}
              </span>
            )}
          </div>
        ))}
        {finished && droppedTotal > 0 && (
          <div className="mt-2" data-testid="dropped-summary">
            <Alert tone="blue">
              {t('search.droppedSummary', {
                count: droppedTotal,
                list: droppedList
                  .map(([k, v]) =>
                    t('search.droppedBy', { count: v, filter: t(`search.drop.${k}`) })
                  )
                  .join(', ')
              })}
              {droppedList[0] &&
                ['employment', 'date', 'workMode'].includes(droppedList[0][0]) &&
                droppedList[0][1] > total && <> {t(`search.dropTip.${droppedList[0][0]}`)}</>}
            </Alert>
          </div>
        )}
        {s.toRank > 0 && (
          <div className="mt-3">
            <div className="mb-1 flex justify-between text-xs text-slate-500">
              <span>{t('search.ranking')}</span>
              <span>
                {s.ranked} / {s.toRank}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className="h-full bg-accent-600 transition-all"
                style={{ width: `${Math.round((s.ranked / Math.max(1, s.toRank)) * 100)}%` }}
              />
            </div>
          </div>
        )}
        {s.modelOffline && <ModelOffline info={s.modelOffline} />}
        {s.message === 'preRank' ? (
          <p className="text-xs text-slate-500">{t('search.preRanking')}</p>
        ) : s.message.startsWith('preRankFailed: ') ? (
          <p className="text-xs text-amber-700 dark:text-amber-300">
            {t('search.preRankFailed', { error: s.message.slice(15) })}
          </p>
        ) : (
          s.message && <p className="text-xs text-amber-700 dark:text-amber-300">{s.message}</p>
        )}
        {!!s.rankCapped && (
          <p className="text-xs text-slate-500">
            {t('search.rankCapped', { count: s.rankCapped })}
          </p>
        )}
        {s.claudeUsage && s.claudeUsage.fiveHour !== null && (
          <p className="text-xs text-slate-500" data-testid="claude-usage">
            {t('search.claudeUsage', { percent: s.claudeUsage.fiveHour })}
          </p>
        )}
        {!!s.preRankSkipped && (
          <p className="text-xs text-slate-500" data-testid="prerank-skipped">
            {t('search.preRankSkipped', { count: s.preRankSkipped })}
          </p>
        )}
      </div>
    </Card>
  )
}

function ModelOffline({ info }: { info: NonNullable<SearchStatus['modelOffline']> }) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  return (
    <div className="mt-2" data-testid="model-offline">
      <Alert tone="red">
        <p className="font-medium">
          {t(
            info.reason === 'planLimit'
              ? 'search.modelOffline.titleLimit'
              : 'search.modelOffline.title',
            { provider: info.provider }
          )}
        </p>
        <p className="mt-1">
          {t(`search.modelOffline.${info.reason}`, {
            provider: info.provider,
            url: info.baseUrl,
            time: info.resetsAt ? new Date(info.resetsAt).toLocaleString() : ''
          })}
        </p>
        {failed && <p className="mt-1">{t('search.modelOffline.stillDown')}</p>}
        <div className="mt-2">
          <Button
            size="sm"
            loading={busy}
            onClick={() => {
              setBusy(true)
              setFailed(false)
              void call('search:retryModel')
                .then((ok) => setFailed(!ok))
                .finally(() => setBusy(false))
            }}
          >
            {t('search.modelOffline.retry')}
          </Button>
        </div>
      </Alert>
    </div>
  )
}
