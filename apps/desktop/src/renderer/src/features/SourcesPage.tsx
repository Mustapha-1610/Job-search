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
  Switch,
  Tabs,
  Textarea
} from '../components/ui'
import { call, useIpc } from '../lib/api'
import { useNav } from '../lib/nav'
import { ApplyModeBadge } from './shared'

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
  const [kind, setKind] = useState<'all' | SourceInfo['kind']>('all')
  const list = (sources.data ?? []).filter((s) => kind === 'all' || s.kind === kind)
  const refresh = (): void => void qc.invalidateQueries({ queryKey: ['sources:list'] })
  const info = useIpc('app:info')

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title={t('sources.title')} description={t('sources.subtitle')} />
      <div className="grid grid-cols-1 gap-5">
        <AddPlatform onAdded={refresh} />
        <Card>
          <CardHeader
            title={t('sources.list')}
            description={t('sources.listHint')}
            actions={
              <Tabs
                value={kind}
                onChange={setKind}
                items={(['all', 'public_service', 'remote_feed', 'ats', 'user'] as const).map(
                  (k) => ({ value: k, label: t(`sources.kind.${k}`) })
                )}
              />
            }
          />
          <ul>
            {list.map((s) => (
              <li
                key={s.id}
                className="flex items-center gap-4 border-b border-slate-100 px-5 py-3 last:border-0 dark:border-slate-800"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate font-medium">{s.name}</p>
                    <ApplyModeBadge mode={s.applyMode} />
                  </div>
                  <p className="truncate text-xs text-slate-500">
                    {t(`sources.kind.${s.kind}`)} ·{' '}
                    {s.regions === 'global'
                      ? t('sources.global')
                      : s.regions.slice(0, 8).join(', ') + (s.regions.length > 8 ? '…' : '')}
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
                  onClick={() => void reportSource(s, info.data)}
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
                    onClick={() => void call('sources:remove', s.id).then(refresh)}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </Button>
                )}
                <Switch
                  checked={s.enabled}
                  onChange={(v) =>
                    void call('sources:toggle', { id: s.id, enabled: v }).then(refresh)
                  }
                  label={<span className="sr-only">{s.name}</span>}
                />
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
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
            <Button
              variant="primary"
              disabled={!valid}
              loading={busy}
              onClick={() => void submit(true)}
            >
              {t('sources.prepare')}
            </Button>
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
