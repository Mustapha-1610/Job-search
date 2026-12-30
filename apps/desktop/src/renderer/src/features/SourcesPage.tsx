import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { ExternalLink, Flag, Plus, Search, Trash2 } from 'lucide-react'
import type { PlatformCheckResult, SourceInfo } from '@shared/types'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  Field,
  Input,
  PageHeader,
  Select,
  Switch,
  Textarea
} from '../components/ui'
import { call, useIpc } from '../lib/api'
import { useNav } from '../lib/nav'
import { ApplyModeBadge, useApplyInApp } from './shared'
import { countryName } from '../lib/format'
import { SOURCE_SECTIONS, sourceCovers, sourceSection } from '@shared/source-sections'

const VERDICT_TONE = {
  search_and_apply: 'green',
  search_only: 'blue',
  manual_only: 'slate',
  not_supported: 'red'
} as const

const ISSUES_URL = 'https://github.com/Mustapha-1610/Job-search/issues/new'

/**
 * Opens a pre-filled GitHub issue for a source that stopped working. Holds only
 * technical details (source, last result, app version): no profile or CV data.
 */
async function reportSource(
  s: SourceInfo,
  info: { version: string; platform: string } | undefined
): Promise<void> {
  const body = [
    `Source: ${s.name} (${s.id})`,
    `Homepage: ${s.homepage || '-'}`,
    `Last search: ${s.last ? `${s.last.state}, ${s.last.found} jobs` : 'not used yet'}`,
    `Message: ${s.last?.message || '-'}`,
    `App: ${info?.version ?? '?'} on ${info?.platform ?? '?'}`,
    '',
    'What went wrong (optional):'
  ].join('\n')
  const url = `${ISSUES_URL}?${new URLSearchParams({ title: `Source not working: ${s.name}`, labels: 'source', body })}`
  await call('app:openExternal', url)
}

export function SourcesPage() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const sources = useIpc('sources:list')
  const [query, setQuery] = useState('')
  const [country, setCountry] = useState('')
  const refresh = (): void => void qc.invalidateQueries({ queryKey: ['sources:list'] })
  const info = useIpc('app:info')
  const all = sources.data ?? []
  const needle = query.trim().toLowerCase()
  const list = all.filter(
    (s) =>
      (!country || sourceCovers(s, country)) &&
      (!needle ||
        s.name.toLowerCase().includes(needle) ||
        s.homepage.toLowerCase().includes(needle) ||
        (s.tags ?? []).some((tag) => t(`sources.tag.${tag}`).toLowerCase().includes(needle)))
  )
  const countries = [...new Set(all.flatMap((s) => (s.regions === 'global' ? [] : s.regions)))]
    .filter((c) => c !== 'REMOTE')
    .sort((a, b) => countryName(a).localeCompare(countryName(b)))
  const sections = SOURCE_SECTIONS.map((id) => ({
    id,
    items: list.filter((s) => sourceSection(s) === id)
  })).filter((g) => g.items.length > 0)
  const setMany = (ids: string[], enabled: boolean): void =>
    void call('sources:toggleMany', { ids, enabled }).then(refresh)

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title={t('sources.title')} description={t('sources.subtitle')} />
      <div className="grid grid-cols-1 gap-5">
        <AddPlatform onAdded={refresh} />
        <Card>
          <CardHeader
            title={t('sources.list')}
            description={`${t('sources.listHint')} ${t('sources.summary', {
              count: all.length,
              on: all.filter((s) => s.enabled).length
            })}`}
          />
          <div className="flex flex-wrap gap-2 border-b border-slate-100 px-5 py-3 dark:border-slate-800">
            <Input
              className="max-w-xs"
              placeholder={t('sources.filterPlaceholder')}
              aria-label={t('sources.filterPlaceholder')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <Select
              className="max-w-xs"
              aria-label={t('sources.countryFilter')}
              value={country}
              onChange={(e) => setCountry(e.target.value)}
            >
              <option value="">{t('sources.anyCountry')}</option>
              {countries.map((c) => (
                <option key={c} value={c}>
                  {countryName(c)}
                </option>
              ))}
            </Select>
          </div>
          {sections.length === 0 && (
            <p className="px-5 py-6 text-sm text-slate-500">{t('sources.none')}</p>
          )}
          {sections.map((g) => {
            const on = g.items.filter((s) => s.enabled).length
            return (
              <section key={g.id} aria-labelledby={`sources-${g.id}`}>
                <div className="flex items-center gap-3 border-b border-slate-100 bg-slate-50 px-5 py-2 dark:border-slate-800 dark:bg-slate-900/60">
                  <h3 id={`sources-${g.id}`} className="flex-1 text-sm font-semibold">
                    {t(`sources.section.${g.id}`)}
                    <span className="ml-2 text-xs font-normal text-slate-500">
                      {t('sources.count', { on, total: g.items.length })}
                    </span>
                  </h3>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={on === g.items.length}
                    onClick={() =>
                      setMany(
                        g.items.map((s) => s.id),
                        true
                      )
                    }
                  >
                    {t('sources.allOn')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={on === 0}
                    onClick={() =>
                      setMany(
                        g.items.map((s) => s.id),
                        false
                      )
                    }
                  >
                    {t('sources.allOff')}
                  </Button>
                </div>
                <ul>
                  {g.items.map((s) => (
                    <SourceRow key={s.id} s={s} info={info.data} onChange={refresh} />
                  ))}
                </ul>
              </section>
            )
          })}
        </Card>
      </div>
    </div>
  )
}

function SourceRow({
  s,
  info,
  onChange
}: {
  s: SourceInfo
  info: { version: string; platform: string } | undefined
  onChange: () => void
}) {
  const { t } = useTranslation()
  return (
    <li className="flex items-center gap-4 border-b border-slate-100 px-5 py-3 last:border-0 dark:border-slate-800">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate font-medium">{s.name}</p>
          <ApplyModeBadge mode={s.applyMode} />
          {(s.tags ?? []).map((tag) => (
            <Badge key={tag} tone="blue">
              {t(`sources.tag.${tag}`)}
            </Badge>
          ))}
        </div>
        <p className="truncate text-xs text-slate-500">
          {t(`sources.kind.${s.kind}`)} ·{' '}
          {s.regions === 'global'
            ? t('sources.global')
            : s.regions
                .slice(0, 8)
                .map((c) => countryName(c))
                .join(', ') + (s.regions.length > 8 ? '…' : '')}
          {s.last &&
            s.last.state !== 'failed' &&
            ` · ${t('sources.lastFound', { count: s.last.found })}`}
        </p>
        {s.last?.state === 'failed' && (
          <p className="mt-0.5 truncate text-xs text-red-700 dark:text-red-400">
            {t('sources.lastFailed', { message: s.last.message })}
          </p>
        )}
      </div>
      <Button
        size="sm"
        variant="ghost"
        aria-label={t('sources.report', { name: s.name })}
        title={t('sources.report', { name: s.name })}
        onClick={() => void reportSource(s, info)}
      >
        <Flag className="size-4" aria-hidden />
      </Button>
      {s.homepage && (
        <Button
          size="sm"
          variant="ghost"
          aria-label={t('sources.open')}
          onClick={() => void call('app:openExternal', s.homepage)}
        >
          <ExternalLink className="size-4" aria-hidden />
        </Button>
      )}
      {s.kind === 'user' && (
        <Button
          size="sm"
          variant="ghost"
          aria-label={t('common.remove')}
          onClick={() => void call('sources:remove', s.id).then(onChange)}
        >
          <Trash2 className="size-4" aria-hidden />
        </Button>
      )}
      <Switch
        checked={s.enabled}
        onChange={(v) => void call('sources:toggle', { id: s.id, enabled: v }).then(onChange)}
        label={<span className="sr-only">{s.name}</span>}
      />
    </li>
  )
}

function AddPlatform({ onAdded }: { onAdded: () => void }) {
  const { t } = useTranslation()
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<PlatformCheckResult | null>(null)
  const [added, setAdded] = useState(false)
  const [error, setError] = useState('')
  const check = async (): Promise<void> => {
    setBusy(true)
    setResult(null)
    setAdded(false)
    setError('')
    try {
      setResult(await call('platform:check', url.trim()))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card>
      <CardHeader title={t('sources.addTitle')} description={t('sources.addHint')} />
      <div className="grid grid-cols-1 gap-4 p-5">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (url.trim()) void check()
          }}
        >
          <Input placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} />
          <Button type="submit" variant="primary" loading={busy} disabled={!url.trim()}>
            <Search className="size-4" aria-hidden />
            {t('sources.check')}
          </Button>
        </form>
        {error && <Alert tone="red">{error}</Alert>}
        {result && (
          <div className="rounded-lg border border-slate-200 p-4 dark:border-slate-700">
            <div className="flex items-center gap-2">
              <Badge tone={VERDICT_TONE[result.verdict]}>
                {t(`platform.verdict.${result.verdict}`)}
              </Badge>
              <span className="font-medium">{result.name}</span>
            </div>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              {t(result.reasonKey, { detail: result.detail, name: result.name })}
            </p>
            {result.canAdd && (
              <div className="mt-3">
                {added ? (
                  <Alert tone="green">{t('sources.added')}</Alert>
                ) : (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() =>
                      void call('platform:add', result as unknown as Record<string, unknown>).then(
                        (ok) => {
                          setAdded(ok)
                          onAdded()
                        }
                      )
                    }
                  >
                    <Plus className="size-4" aria-hidden />
                    {t('sources.addSource')}
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </Card>
  )
}

export function AddJobByUrl({ startOpen = false }: { startOpen?: boolean }) {
  const { t } = useTranslation()
  const applyInApp = useApplyInApp()
  const openApplication = useNav((s) => s.openApplication)
  const [open, setOpen] = useState(startOpen)
  const [form, setForm] = useState({ url: '', title: '', company: '', description: '' })
  const [ranked, setRanked] = useState<{ grade: string; target: string; title: string } | null>(
    null
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm({ ...form, [k]: e.target.value })
  const submit = async (apply: boolean): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      const { jobId } = await call('jobs:addByUrl', form)
      if (jobId && apply) {
        const r = await call('apply:start', { jobIds: [jobId], allowDuplicate: false })
        const list = await call('apply:list')
        const app = list.find((a) => a.jobId === jobId)
        if (app) openApplication(app.id)
        else if (r.skipped.length) setError(t('results.alreadyApplied'))
      } else if (jobId) {
        await call('jobs:save', { jobId, saved: true })
        const r = await call('jobs:rankNow', jobId)
        setRanked(r ? { grade: r.grade, target: r.target, title: form.title } : null)
        setForm({ url: '', title: '', company: '', description: '' })
        setOpen(startOpen)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const valid = /^https?:\/\//.test(form.url) && form.title.trim() && form.company.trim()
  return (
    <Card>
      <CardHeader
        title={t('sources.manualTitle')}
        description={t('sources.manualHint')}
        actions={
          !open && (
            <Button size="sm" onClick={() => setOpen(true)}>
              <Plus className="size-4" aria-hidden />
              {t('sources.manualAdd')}
            </Button>
          )
        }
      />
      {open && (
        <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-2">
          <Field label={t('sources.jobUrl')} className="md:col-span-2">
            <Input
              placeholder="https://www.linkedin.com/jobs/view/…"
              value={form.url}
              onChange={set('url')}
            />
          </Field>
          <Field label={t('sources.jobTitle')}>
            <Input value={form.title} onChange={set('title')} />
          </Field>
          <Field label={t('sources.company')}>
            <Input value={form.company} onChange={set('company')} />
          </Field>
          <Field
            label={t('sources.description')}
            hint={t('sources.descriptionHint')}
            className="md:col-span-2"
          >
            <Textarea rows={6} value={form.description} onChange={set('description')} />
          </Field>
          {error && (
            <div className="md:col-span-2">
              <Alert tone="red">{error}</Alert>
            </div>
          )}
          <div className="flex justify-end gap-2 md:col-span-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button disabled={!valid} loading={busy} onClick={() => void submit(false)}>
              {t('sources.saveAndRank')}
            </Button>
            {applyInApp && (
              <Button
                variant="primary"
                disabled={!valid}
                loading={busy}
                onClick={() => void submit(true)}
              >
                {t('sources.prepare')}
              </Button>
            )}
          </div>
        </div>
      )}
      {ranked && (
        <div className="border-t border-slate-100 px-5 py-3 dark:border-slate-800" role="status">
          <Alert tone="green">
            {t('sources.rankedResult', {
              title: ranked.title,
              grade: ranked.grade,
              target: ranked.target
            })}
          </Alert>
        </div>
      )}
    </Card>
  )
}
