import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { Inbox } from 'lucide-react'
import { checkFilters } from '@shared/match'
import type { JobWithScore } from '@shared/types'
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Empty,
  Input,
  PageHeader,
  Select,
  Tabs
} from '../components/ui'
import { call, useIpc } from '../lib/api'
import { countryName } from '../lib/format'
import { useNav } from '../lib/nav'
import { JobCard, JobDetail, useApplyInApp } from './shared'
import { SearchProgress } from './SearchPage'

export function useJobActions() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const openApplication = useNav((s) => s.openApplication)
  const go = useNav((s) => s.go)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const refresh = (): void => {
    for (const k of ['search:results', 'jobs:saved', 'apply:list'])
      void qc.invalidateQueries({ queryKey: [k] })
  }
  return {
    message,
    setMessage,
    busy,
    toggleSave: async (job: JobWithScore) => {
      await call('jobs:save', { jobId: job.id, saved: !job.saved })
      refresh()
    },
    markApplied: async (jobId: number, applied: boolean) => {
      await call('jobs:markApplied', { jobId, applied })
      refresh()
    },
    apply: async (jobIds: number[]) => {
      setBusy(true)
      try {
        const res = await call('apply:start', { jobIds, allowDuplicate: false })
        refresh()
        const parts = [t('apply.queued', { count: res.queued.length })]
        const dup = res.skipped.filter((s) => s.reason === 'alreadyApplied').length
        const noCv = res.skipped.filter((s) => s.reason === 'noCv').length
        if (dup) parts.push(t('apply.skippedDuplicate', { count: dup }))
        if (noCv) parts.push(t('apply.skippedNoCv', { count: noCv }))
        setMessage(parts.join(' '))
        if (res.queued.length === 1) openApplication(res.queued[0]!)
        else if (res.queued.length > 1) go('applications')
      } catch (e) {
        setMessage(e instanceof Error ? e.message : String(e))
      } finally {
        setBusy(false)
      }
    }
  }
}

export function ResultsPage() {
  const { t } = useTranslation()
  const results = useIpc('search:results', null, { refetchInterval: 4000 })
  const status = useIpc('search:status')
  const actions = useJobActions()
  const [country, setCountry] = useState<string>('all')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [checked, setChecked] = useState<Set<number>>(new Set())
  const applyInApp = useApplyInApp()
  const [hideIneligible, setHideIneligible] = useState(true)
  const [hideMismatch, setHideMismatch] = useState(true)
  // Weak matches stay out of sight (and out of "Apply to all") until the user widens it.
  const [minGrade, setMinGrade] = useState('C')
  const [text, setText] = useState('')

  const jobs = useMemo(() => results.data?.jobs ?? [], [results.data])
  const filters = results.data?.filters ?? null

  // Each hidden job is counted under the first rule that hides it.
  const { shown, hidden } = useMemo(() => {
    const order = 'ABCDE'
    const hidden = { mismatch: 0, grade: 0, ineligible: 0 }
    const shown = jobs.filter((j) => {
      const breaks = !!filters && checkFilters(j, j.best?.facts, filters).verdict === 'mismatch'
      if (breaks && hideMismatch) hidden.mismatch++
      else if (hideIneligible && j.best && !j.best.eligible) hidden.ineligible++
      else if (j.best && order.indexOf(j.best.grade) > order.indexOf(minGrade)) hidden.grade++
      else return true
      return false
    })
    return { shown, hidden }
  }, [jobs, filters, hideMismatch, hideIneligible, minGrade])
  const hiddenTotal = hidden.mismatch + hidden.grade + hidden.ineligible

  const byCountry = useMemo(() => {
    const m = new Map<string, number>()
    for (const j of shown) m.set(j.country || '', (m.get(j.country || '') ?? 0) + 1)
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [shown])

  const visible = useMemo(() => {
    const q = text.toLowerCase()
    return shown.filter(
      (j) =>
        (country === 'all' || (j.country || '') === country) &&
        (!q || `${j.title} ${j.company}`.toLowerCase().includes(q))
    )
  }, [shown, country, text])

  const selected = visible.find((j) => j.id === selectedId) ?? visible[0] ?? null
  const applicable = visible.filter((j) => !j.applied && (!j.best || j.best.eligible))
  const running = status.data && ['searching', 'ranking'].includes(status.data.state)

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title={t('results.title')}
        description={t('results.subtitle', { count: jobs.length })}
        actions={
          applyInApp && (
            <>
              <Button
                disabled={checked.size === 0}
                loading={actions.busy}
                onClick={() => void actions.apply([...checked]).then(() => setChecked(new Set()))}
              >
                {t('results.applySelected', { count: checked.size })}
              </Button>
              <Button
                variant="primary"
                disabled={applicable.length === 0}
                loading={actions.busy}
                onClick={() => void actions.apply(applicable.map((j) => j.id))}
              >
                {t('results.applyAll', { count: applicable.length })}
              </Button>
            </>
          )
        }
      />
      {running && (
        <div className="mb-4">
          <SearchProgress />
        </div>
      )}
      {actions.message && (
        <div className="mb-4">
          <Alert tone="blue">{actions.message}</Alert>
        </div>
      )}
      {jobs.length === 0 ? (
        <Card>
          <Empty icon={<Inbox className="size-8" />} title={t('results.emptyTitle')}>
            {t('results.emptyHint')}
          </Empty>
        </Card>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <Tabs
              value={country}
              onChange={setCountry}
              items={[
                { value: 'all', label: `${t('results.allCountries')} (${shown.length})` },
                ...byCountry.map(([c, n]) => ({ value: c, label: `${countryName(c)} (${n})` }))
              ]}
            />
          </div>
          <div className="mb-3 flex flex-wrap items-center gap-4">
            <Input
              className="w-64"
              placeholder={t('results.filterPlaceholder')}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <label className="flex items-center gap-2 text-sm">
              {t('results.minGrade')}
              <Select
                className="w-20"
                value={minGrade}
                onChange={(e) => setMinGrade(e.target.value)}
              >
                {['A', 'B', 'C', 'D', 'E'].map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </Select>
            </label>
            <Checkbox
              checked={hideIneligible}
              onChange={setHideIneligible}
              label={t('results.hideIneligible')}
            />
            <Checkbox
              checked={hideMismatch}
              onChange={setHideMismatch}
              label={t('results.hideMismatch')}
            />
          </div>
          {hiddenTotal > 0 && (
            <p
              className="mb-3 text-sm text-slate-600 dark:text-slate-400"
              data-testid="hidden-jobs"
            >
              {t('results.hidden', {
                count: hiddenTotal,
                list: (['mismatch', 'grade', 'ineligible'] as const)
                  .filter((k) => hidden[k] > 0)
                  .map((k) => t(`results.hiddenBy.${k}`, { count: hidden[k], grade: minGrade }))
                  .join(', ')
              })}{' '}
              <button
                type="button"
                className="font-medium text-accent-700 underline dark:text-accent-100"
                onClick={() => {
                  setHideMismatch(false)
                  setHideIneligible(false)
                  setMinGrade('E')
                }}
              >
                {t('results.showAll')}
              </button>
            </p>
          )}
          <div className="grid min-h-0 flex-1 grid-cols-[minmax(320px,2fr)_3fr] gap-4">
            <Card className="scroll-thin overflow-y-auto">
              {visible.length === 0 && <Empty title={t('results.noneMatch')} />}
              {visible.map((j) => (
                <JobCard
                  key={j.id}
                  job={j}
                  selected={selected?.id === j.id}
                  onSelect={() => setSelectedId(j.id)}
                  filters={filters}
                  checked={checked.has(j.id)}
                  onCheck={
                    applyInApp
                      ? (v) =>
                          setChecked((s) => {
                            const n = new Set(s)
                            if (v) n.add(j.id)
                            else n.delete(j.id)
                            return n
                          })
                      : undefined
                  }
                  onToggleSave={() => void actions.toggleSave(j)}
                />
              ))}
            </Card>
            <Card className="min-h-0 overflow-hidden">
              {selected && (
                <JobDetail
                  job={selected}
                  applying={actions.busy}
                  onApply={() => void actions.apply([selected.id])}
                  onMarkApplied={(v) => void actions.markApplied(selected.id, v)}
                />
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  )
}

export function SavedPage() {
  const { t } = useTranslation()
  const saved = useIpc('jobs:saved')
  const actions = useJobActions()
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const jobs = saved.data ?? []
  const selected = jobs.find((j) => j.id === selectedId) ?? jobs[0] ?? null
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title={t('saved.title')}
        description={t('saved.subtitle', { count: jobs.length })}
      />
      {actions.message && (
        <div className="mb-4">
          <Alert tone="blue">{actions.message}</Alert>
        </div>
      )}
      {jobs.length === 0 ? (
        <Card>
          <Empty title={t('saved.emptyTitle')}>{t('saved.emptyHint')}</Empty>
        </Card>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(320px,2fr)_3fr] gap-4">
          <Card className="scroll-thin overflow-y-auto">
            {jobs.map((j) => (
              <JobCard
                key={j.id}
                job={j}
                selected={selected?.id === j.id}
                onSelect={() => setSelectedId(j.id)}
                onToggleSave={() => void actions.toggleSave(j)}
              />
            ))}
          </Card>
          <Card className="min-h-0 overflow-hidden">
            {selected && (
              <JobDetail
                job={selected}
                applying={actions.busy}
                onApply={() => void actions.apply([selected.id])}
                onMarkApplied={(v) => void actions.markApplied(selected.id, v)}
              />
            )}
          </Card>
        </div>
      )}
    </div>
  )
}
