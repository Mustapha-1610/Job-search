import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  CheckCircle2,
  CircleAlert,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  RefreshCw
} from 'lucide-react'
import type { ApplicationStatus, ApplicationWithJob, CvContent } from '@shared/types'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  Empty,
  PageHeader,
  Select,
  Tabs,
  Textarea
} from '../components/ui'
import { call, useIpc } from '../lib/api'
import { countryName, shortDate } from '../lib/format'
import { useNav } from '../lib/nav'
import { ApplyModeBadge } from './shared'

const STATUS_TONE: Record<
  ApplicationStatus,
  'slate' | 'green' | 'amber' | 'red' | 'blue' | 'accent'
> = {
  draft: 'slate',
  generating: 'blue',
  needs_review: 'amber',
  approved: 'blue',
  submitting: 'amber',
  submitted: 'green',
  manual_done: 'green',
  interview: 'accent',
  offer: 'green',
  rejected: 'red',
  failed: 'red'
}

export function StatusBadge({ status }: { status: ApplicationStatus }) {
  const { t } = useTranslation()
  return (
    <Badge tone={STATUS_TONE[status]}>
      {status === 'generating' && <Loader2 className="size-3 animate-spin" aria-hidden />}
      {t(`status.${status}`)}
    </Badge>
  )
}

export function ApplicationsPage() {
  const { t } = useTranslation()
  const applicationId = useNav((s) => s.applicationId)
  const openApplication = useNav((s) => s.openApplication)
  const go = useNav((s) => s.go)
  const list = useIpc('apply:list', undefined, { refetchInterval: 2000 })
  const [tab, setTab] = useState<'review' | 'progress' | 'sent' | 'all'>('all')
  const [exported, setExported] = useState('')
  const apps = useMemo(() => list.data ?? [], [list.data])

  const groups = useMemo(
    () => ({
      review: apps.filter((a) => a.status === 'needs_review'),
      progress: apps.filter((a) =>
        ['draft', 'generating', 'approved', 'submitting', 'failed'].includes(a.status)
      ),
      sent: apps.filter((a) =>
        ['submitted', 'manual_done', 'interview', 'offer', 'rejected'].includes(a.status)
      ),
      all: apps
    }),
    [apps]
  )

  if (applicationId) return <ReviewScreen id={applicationId} onBack={() => go('applications')} />

  return (
    <div>
      <PageHeader
        title={t('apps.title')}
        description={t('apps.subtitle')}
        actions={
          <Button
            onClick={() =>
              void call('apply:exportCsv').then((p) => {
                if (p) setExported(p)
              })
            }
          >
            <Download className="size-4" aria-hidden />
            {t('apps.exportCsv')}
          </Button>
        }
      />
      {exported && (
        <div className="mb-4">
          <Alert tone="green">{t('apps.exported', { path: exported })}</Alert>
        </div>
      )}
      <div className="mb-4">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { value: 'all', label: `${t('apps.tab.all')} (${groups.all.length})` },
            { value: 'review', label: `${t('apps.tab.review')} (${groups.review.length})` },
            { value: 'progress', label: `${t('apps.tab.progress')} (${groups.progress.length})` },
            { value: 'sent', label: `${t('apps.tab.sent')} (${groups.sent.length})` }
          ]}
        />
      </div>
      <Card>
        {groups[tab].length === 0 ? (
          <Empty title={t('apps.empty')}>{t('apps.emptyHint')}</Empty>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-slate-100 text-left text-xs text-slate-500 dark:border-slate-800">
              <tr>
                <th className="px-4 py-2 font-medium">{t('apps.col.job')}</th>
                <th className="px-4 py-2 font-medium">{t('apps.col.country')}</th>
                <th className="px-4 py-2 font-medium">{t('apps.col.date')}</th>
                <th className="px-4 py-2 font-medium">{t('apps.col.mode')}</th>
                <th className="px-4 py-2 font-medium">{t('apps.col.status')}</th>
              </tr>
            </thead>
            <tbody>
              {groups[tab].map((a) => (
                <tr
                  key={a.id}
                  className="cursor-pointer border-b border-slate-100 last:border-0 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50"
                  onClick={() => openApplication(a.id)}
                >
                  <td className="px-4 py-3">
                    <p className="font-medium">{a.job.title}</p>
                    <p className="text-xs text-slate-500">{a.job.company}</p>
                  </td>
                  <td className="px-4 py-3">{countryName(a.job.country)}</td>
                  <td className="px-4 py-3 text-slate-500">
                    {shortDate(a.submittedAt ?? a.createdAt)}
                  </td>
                  <td className="px-4 py-3">
                    <ApplyModeBadge mode={a.applyMode} />
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={a.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  )
}

function changedBullets(
  base: CvContent | null,
  tailored: CvContent | null
): { before: string; after: string }[] {
  if (!base || !tailored) return []
  const flat = (c: CvContent): Map<string, string> =>
    new Map(
      c.sections
        .flatMap((s) => [...s.entries.flatMap((e) => e.bullets), ...s.lines])
        .map((b) => [b.text, b.text])
    )
  const a = [...flat(base).keys()]
  const b = [...flat(tailored).keys()]
  const removed = a.filter((x) => !b.includes(x))
  const added = b.filter((x) => !a.includes(x))
  const pairs: { before: string; after: string }[] = []
  for (let i = 0; i < Math.max(removed.length, added.length); i++)
    pairs.push({ before: removed[i] ?? '', after: added[i] ?? '' })
  return pairs
}

function CopyRow({ label, value }: { label: string; value: string }) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)
  if (!value) return null
  return (
    <div className="flex items-center gap-3 border-b border-slate-100 py-2 last:border-0 dark:border-slate-800">
      <span className="w-40 shrink-0 text-xs text-slate-500">{label}</span>
      <span className="min-w-0 flex-1 truncate text-sm">{value}</span>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          void navigator.clipboard.writeText(value)
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        }}
      >
        <Copy className="size-3.5" aria-hidden />
        {copied ? t('common.copied') : t('common.copy')}
      </Button>
    </div>
  )
}

function ReviewScreen({ id, onBack }: { id: number; onBack: () => void }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const appQ = useIpc('apply:get', id, {
    refetchInterval: (q) =>
      q.state.data &&
      ['draft', 'generating', 'approved', 'submitting'].includes(q.state.data.status)
        ? 1500
        : false
  })
  const profile = useIpc('profile:get')
  const cvs = useIpc('cv:list')
  const [edited, setEdited] = useState<string | null>(null)
  const [busy, setBusy] = useState('')
  const app = appQ.data
  if (!app) return null
  const letter = edited ?? app.coverLetter
  const dirty = edited !== null
  const base = cvs.data?.find((c) => c.id === app.cvId)?.content ?? null
  const diff = changedBullets(base, app.tailoredContent)
  // Jobs the user applied to on the site have no documents here, only a status and notes.
  const written = !!app.coverLetter || !!app.tailoredContent || app.checks.length > 0
  const failed = app.checks.filter((c) => !c.ok)
  const p = profile.data
  const refresh = (): void => {
    void qc.invalidateQueries({ queryKey: ['apply:get'] })
    void qc.invalidateQueries({ queryKey: ['apply:list'] })
  }
  const act = async (name: string, fn: () => Promise<unknown>): Promise<void> => {
    setBusy(name)
    try {
      await fn()
      refresh()
    } finally {
      setBusy('')
    }
  }
  const saveLetter = (): Promise<unknown> =>
    dirty
      ? call('apply:saveEdits', { id, coverLetter: letter }).then(() => setEdited(null))
      : Promise.resolve()
  const errorText = app.error.startsWith('fallback:')
    ? t('apply.fallback', {
        reason: t(`apply.reason.${app.error.slice(9).split(':')[0]?.split(',')[0] || 'other'}`, {
          defaultValue: app.error.slice(9)
        })
      })
    : app.error && !['manual', 'assisted'].includes(app.error)
      ? t(`apply.error.${app.error}`, { defaultValue: app.error })
      : ''

  return (
    <div className="mx-auto max-w-6xl">
      <button
        onClick={onBack}
        className="mb-4 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900 dark:text-slate-400"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t('apps.back')}
      </button>
      <PageHeader
        title={app.job.title}
        description={`${app.job.company} · ${[app.job.city, countryName(app.job.country)].filter(Boolean).join(', ')}`}
        actions={
          <>
            {written && <ApplyModeBadge mode={app.applyMode} />}
            <StatusBadge status={app.status} />
          </>
        }
      />

      {app.status === 'generating' || app.status === 'draft' ? (
        <Card>
          <Empty icon={<Loader2 className="size-8 animate-spin" />} title={t('apply.generating')}>
            {t('apply.generatingHint')}
          </Empty>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-5">
          {errorText && <Alert tone={app.status === 'failed' ? 'red' : 'amber'}>{errorText}</Alert>}
          {app.status === 'submitting' &&
            (app.error === 'manual' ||
              app.error === 'assisted' ||
              app.error.startsWith('fallback')) && (
              <Alert tone="blue">
                <div className="flex items-center justify-between gap-4">
                  <span>
                    {app.error === 'manual' ? t('apply.manualHint') : t('apply.assistedHint')}
                  </span>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => void act('done', () => call('apply:markDone', id))}
                  >
                    {t('apply.markSent')}
                  </Button>
                </div>
              </Alert>
            )}
          {app.status === 'submitted' && (
            <Alert tone="green">
              {t('apply.submittedAt', { date: shortDate(app.submittedAt) })}
            </Alert>
          )}

          {app.status === 'needs_review' && (
            <Card>
              <div className="flex flex-wrap items-center justify-between gap-3 p-4">
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {failed.length > 0
                    ? t('apply.checksFailed', { count: failed.length })
                    : t('apply.readyToSend')}
                </p>
                <div className="flex gap-2">
                  <Button
                    variant="ghost"
                    loading={busy === 'skip'}
                    onClick={() => void act('skip', () => call('apply:skip', id).then(onBack))}
                  >
                    {t('apply.skip')}
                  </Button>
                  <Button
                    loading={busy === 'regen'}
                    onClick={() =>
                      void act('regen', () =>
                        call('apply:regenerate', id).then(() => setEdited(null))
                      )
                    }
                  >
                    <RefreshCw className="size-4" aria-hidden />
                    {t('apply.regenerate')}
                  </Button>
                  <Button
                    variant="primary"
                    loading={busy === 'approve'}
                    onClick={() =>
                      void act('approve', () => saveLetter().then(() => call('apply:approve', id)))
                    }
                  >
                    {app.applyMode === 'auto'
                      ? t('apply.approveSend')
                      : app.applyMode === 'assisted'
                        ? t('apply.approveOpen')
                        : t('apply.approveManual')}
                  </Button>
                </div>
              </div>
            </Card>
          )}

          {written && (
            <>
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <Card>
                  <CardHeader
                    title={t('apply.letter')}
                    actions={
                      <>
                        {dirty && (
                          <Button
                            size="sm"
                            loading={busy === 'save'}
                            onClick={() => void act('save', saveLetter)}
                          >
                            {t('common.save')}
                          </Button>
                        )}
                        {app.coverLetterPdfPath && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => void call('app:openPath', app.coverLetterPdfPath)}
                          >
                            <FileText className="size-3.5" aria-hidden />
                            {t('apply.openPdf')}
                          </Button>
                        )}
                      </>
                    }
                  />
                  <div className="p-4">
                    <Textarea
                      rows={18}
                      value={letter}
                      onChange={(e) => setEdited(e.target.value)}
                    />
                    <p className="mt-1 text-xs text-slate-500">
                      {t('apply.words', { count: letter.split(/\s+/).filter(Boolean).length })}
                    </p>
                  </div>
                </Card>
                <div className="grid grid-cols-1 content-start gap-5">
                  <Card>
                    <CardHeader
                      title={t('apply.cvChanges')}
                      actions={
                        app.pdfPath && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => void call('app:openPath', app.pdfPath)}
                          >
                            <FileText className="size-3.5" aria-hidden />
                            {t('apply.openPdf')}
                          </Button>
                        )
                      }
                    />
                    <div className="grid grid-cols-1 gap-3 p-4 text-sm">
                      {diff.length === 0 && (
                        <p className="text-slate-500">{t('apply.noCvChanges')}</p>
                      )}
                      {diff.map((d, i) => (
                        <div key={i} className="grid grid-cols-1 gap-1">
                          {d.before && (
                            <p className="rounded bg-red-50 px-2 py-1 text-red-900 line-through decoration-red-400 dark:bg-red-950/40 dark:text-red-200">
                              {d.before}
                            </p>
                          )}
                          {d.after && (
                            <p className="rounded bg-emerald-50 px-2 py-1 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                              {d.after}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </Card>
                  <Card>
                    <CardHeader title={t('apply.checks')} />
                    <ul className="grid grid-cols-1 gap-2 p-4 text-sm">
                      {app.checks.map((c) => (
                        <li key={c.id} className="flex items-start gap-2">
                          {c.ok ? (
                            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-500" />
                          ) : (
                            <CircleAlert className="mt-0.5 size-4 shrink-0 text-red-500" />
                          )}
                          <span>
                            {t(`check.${c.id}`)}
                            {!c.ok && c.message && (
                              <span className="text-slate-500"> ({c.message})</span>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                    {app.lintHints.length > 0 && (
                      <div className="border-t border-slate-100 p-4 dark:border-slate-800">
                        <p className="mb-2 text-xs font-medium text-slate-500">
                          {t('apply.hints')}
                        </p>
                        <ul className="grid grid-cols-1 gap-1 text-xs text-slate-600 dark:text-slate-400">
                          {app.lintHints.slice(0, 12).map((h, i) => (
                            <li key={i}>• {h}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </Card>
                </div>
              </div>

              <Card>
                <CardHeader
                  title={t('apply.pack')}
                  description={t('apply.packHint')}
                  actions={
                    <Button
                      size="sm"
                      onClick={() => void call('app:openExternal', app.job.applyUrl || app.job.url)}
                    >
                      <ExternalLink className="size-3.5" aria-hidden />
                      {t('apply.openJob')}
                    </Button>
                  }
                />
                <div className="px-5 py-2">
                  {p && (
                    <>
                      <CopyRow label={t('profile.firstName')} value={p.firstName} />
                      <CopyRow label={t('profile.lastName')} value={p.lastName} />
                      <CopyRow label={t('profile.email')} value={p.email} />
                      <CopyRow label={t('profile.phone')} value={p.phone} />
                      <CopyRow
                        label={t('profile.city')}
                        value={[p.city, p.country].filter(Boolean).join(', ')}
                      />
                      {p.links.map((l) => (
                        <CopyRow key={l.url} label={l.label} value={l.url} />
                      ))}
                      <CopyRow label={t('profile.startDate')} value={p.startDate} />
                    </>
                  )}
                  <CopyRow label={t('apply.letter')} value={letter} />
                  {app.formAnswers.map((f) => (
                    <CopyRow key={f.question} label={f.question} value={f.answer} />
                  ))}
                </div>
              </Card>
            </>
          )}
          {!written && (
            <div>
              <Button
                onClick={() => void call('app:openExternal', app.job.applyUrl || app.job.url)}
              >
                <ExternalLink className="size-4" aria-hidden />
                {t('apply.openJob')}
              </Button>
            </div>
          )}

          <TrackingCard app={app} onChange={refresh} />
        </div>
      )}
    </div>
  )
}

function TrackingCard({ app, onChange }: { app: ApplicationWithJob; onChange: () => void }) {
  const { t } = useTranslation()
  const [notes, setNotes] = useState(app.notes)
  const statuses: ApplicationStatus[] = [
    'submitted',
    'manual_done',
    'interview',
    'offer',
    'rejected'
  ]
  return (
    <Card>
      <CardHeader title={t('apps.tracking')} />
      <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-[200px_1fr]">
        <Select
          value={statuses.includes(app.status) ? app.status : ''}
          onChange={(e) =>
            void call('apply:setStatus', {
              id: app.id,
              status: e.target.value as ApplicationStatus
            }).then(onChange)
          }
        >
          <option value="" disabled>
            {t('apps.setStatus')}
          </option>
          {statuses.map((s) => (
            <option key={s} value={s}>
              {t(`status.${s}`)}
            </option>
          ))}
        </Select>
        <div className="flex gap-2">
          <Textarea
            rows={2}
            placeholder={t('apps.notes')}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <Button
            disabled={notes === app.notes}
            onClick={() =>
              void call('apply:setStatus', {
                id: app.id,
                status: statuses.includes(app.status) ? (app.status as 'submitted') : 'manual_done',
                notes
              }).then(onChange)
            }
          >
            {t('common.save')}
          </Button>
        </div>
      </div>
    </Card>
  )
}
