import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { Check, FileText, Plus, Sparkles, Trash2, Upload, X } from 'lucide-react'
import { ALL_COUNTRIES } from '@shared/countries'
import type { CanWork, Cv, JobTarget, Profile } from '@shared/types'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  Empty,
  Field,
  Input,
  PageHeader,
  Select,
  Tabs,
  Textarea
} from '../components/ui'
import {
  Combobox,
  CountryPicker,
  PhoneInput,
  TagPicker,
  countryCodeFor,
  useCountryOptions
} from '../components/pickers'
import { call, useIpc } from '../lib/api'
import {
  EXCLUDE_OPTIONS,
  keywordOptionsFor,
  useLanguageOptions,
  useLevelOptions,
  useLinkLabelOptions,
  useNoticeOptions,
  useQuestionOptions,
  useSalaryOptions,
  useStartOptions,
  useTitleOptions
} from '../lib/lists'
import { JOB_TITLES, findTitle, titleName } from '@shared/jobTitles'
import { countryName } from '../lib/format'

const CAN_WORK: CanWork[] = [
  'full',
  'student_part_time',
  'remote_only',
  'internship_only',
  'remote_or_internship',
  'none'
]
const uid = (): string => Math.random().toString(36).slice(2, 10)

export function ProfilePage() {
  const { t } = useTranslation()
  const [tab, setTab] = useState<'profile' | 'cvs' | 'targets' | 'answers'>('profile')
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title={t('profile.title')} description={t('profile.subtitle')} />
      <div className="mb-5">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { value: 'profile', label: t('profile.tab.profile') },
            { value: 'cvs', label: t('profile.tab.cvs') },
            { value: 'targets', label: t('profile.tab.targets') },
            { value: 'answers', label: t('profile.tab.answers') }
          ]}
        />
      </div>
      {tab === 'profile' && <ProfileForm />}
      {tab === 'cvs' && <CvManager />}
      {tab === 'targets' && <TargetsManager />}
      {tab === 'answers' && <SavedAnswers />}
    </div>
  )
}

function useProfileDraft() {
  const qc = useQueryClient()
  const q = useIpc('profile:get')
  const [edits, setDraft] = useState<Profile | null>(null)
  const draft = edits ?? q.data ?? null
  const [saved, setSaved] = useState(false)
  const save = async (p: Profile = draft!): Promise<void> => {
    const res = await call('profile:save', p as unknown as Record<string, unknown>)
    setDraft(res)
    qc.setQueryData(['profile:get', null], res)
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }
  return { draft, setDraft, save, saved }
}

function ProfileForm() {
  const { t } = useTranslation()
  const { draft: p, setDraft, save, saved } = useProfileDraft()
  const countryOptions = useCountryOptions()
  const startOptions = useStartOptions()
  const noticeOptions = useNoticeOptions()
  const salaryOptions = useSalaryOptions()
  const linkOptions = useLinkLabelOptions()
  const languageOptions = useLanguageOptions()
  const levelOptions = useLevelOptions()
  if (!p) return null
  const set = <K extends keyof Profile>(k: K, v: Profile[K]): void => setDraft({ ...p, [k]: v })
  const text = (
    k:
      | 'firstName'
      | 'lastName'
      | 'email'
      | 'phone'
      | 'address'
      | 'city'
      | 'country'
      | 'nationality'
      | 'startDate'
      | 'noticePeriod'
      | 'salaryExpectation'
  ) => ({
    value: p[k],
    onChange: (e: { target: { value: string } }) => set(k, e.target.value)
  })
  const usedCountries = new Set(p.workAuthorizations.map((w) => w.country))
  return (
    <div className="grid grid-cols-1 gap-5">
      <Card>
        <CardHeader title={t('profile.contact')} />
        <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-2">
          <Field label={t('profile.firstName')}>
            <Input {...text('firstName')} />
          </Field>
          <Field label={t('profile.lastName')}>
            <Input {...text('lastName')} />
          </Field>
          <Field label={t('profile.email')}>
            <Input type="email" {...text('email')} />
          </Field>
          <Field label={t('profile.phone')}>
            <PhoneInput
              value={p.phone}
              onChange={(v) => set('phone', v)}
              defaultCountry={countryCodeFor(p.country, countryOptions)}
            />
          </Field>
          <Field label={t('profile.address')} className="md:col-span-2">
            <Input {...text('address')} />
          </Field>
          <Field label={t('profile.city')}>
            <Input {...text('city')} />
          </Field>
          <Field label={t('profile.country')}>
            <CountryPicker value={p.country} onChange={(v) => set('country', v)} />
          </Field>
          <Field label={t('profile.nationality')}>
            <CountryPicker value={p.nationality} onChange={(v) => set('nationality', v)} />
          </Field>
          <Field label={t('profile.startDate')} hint={t('profile.startDateHint')}>
            <Combobox
              value={p.startDate}
              options={startOptions}
              allowCustom
              onChange={(v) => set('startDate', v)}
            />
          </Field>
          <Field label={t('profile.noticePeriod')} hint={t('profile.optional')}>
            <Combobox
              value={p.noticePeriod}
              options={noticeOptions}
              allowCustom
              onChange={(v) => set('noticePeriod', v)}
            />
          </Field>
          <Field label={t('profile.salary')} hint={t('profile.salaryHint')}>
            <Combobox
              value={p.salaryExpectation}
              options={salaryOptions}
              allowCustom
              onChange={(v) => set('salaryExpectation', v)}
            />
          </Field>
        </div>
      </Card>

      <Card>
        <CardHeader
          title={t('profile.links')}
          actions={
            <Button size="sm" onClick={() => set('links', [...p.links, { label: '', url: '' }])}>
              <Plus className="size-4" aria-hidden />
              {t('common.add')}
            </Button>
          }
        />
        <div className="grid grid-cols-1 gap-2 p-5">
          {p.links.length === 0 && (
            <p className="text-sm text-slate-500">{t('profile.linksEmpty')}</p>
          )}
          {p.links.map((l, i) => (
            <div key={i} className="flex gap-2">
              <Combobox
                className="w-44 shrink-0"
                placeholder={t('profile.linkLabel')}
                ariaLabel={t('profile.linkLabel')}
                value={l.label}
                options={linkOptions}
                allowCustom
                onChange={(v) =>
                  set(
                    'links',
                    p.links.map((x, j) => (j === i ? { ...x, label: v } : x))
                  )
                }
              />
              <Input
                placeholder="https://"
                value={l.url}
                onChange={(e) =>
                  set(
                    'links',
                    p.links.map((x, j) => (j === i ? { ...x, url: e.target.value } : x))
                  )
                }
              />
              <Button
                variant="ghost"
                aria-label={t('common.remove')}
                onClick={() =>
                  set(
                    'links',
                    p.links.filter((_, j) => j !== i)
                  )
                }
              >
                <X className="size-4" aria-hidden />
              </Button>
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <CardHeader
          title={t('profile.languages')}
          actions={
            <Button
              size="sm"
              onClick={() => set('languages', [...p.languages, { language: '', level: '' }])}
            >
              <Plus className="size-4" aria-hidden />
              {t('common.add')}
            </Button>
          }
        />
        <div className="grid grid-cols-1 gap-2 p-5">
          {p.languages.map((l, i) => (
            <div key={i} className="flex gap-2">
              <Combobox
                className="flex-1"
                placeholder={t('profile.language')}
                ariaLabel={t('profile.language')}
                value={l.language}
                options={languageOptions}
                allowCustom
                onChange={(v) =>
                  set(
                    'languages',
                    p.languages.map((x, j) => (j === i ? { ...x, language: v } : x))
                  )
                }
              />
              <Combobox
                className="flex-1"
                placeholder={t('profile.level')}
                ariaLabel={t('profile.level')}
                value={l.level}
                options={levelOptions}
                allowCustom
                onChange={(v) =>
                  set(
                    'languages',
                    p.languages.map((x, j) => (j === i ? { ...x, level: v } : x))
                  )
                }
              />
              <Button
                variant="ghost"
                aria-label={t('common.remove')}
                onClick={() =>
                  set(
                    'languages',
                    p.languages.filter((_, j) => j !== i)
                  )
                }
              >
                <X className="size-4" aria-hidden />
              </Button>
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <CardHeader title={t('profile.workRights')} description={t('profile.workRightsHint')} />
        <div className="grid grid-cols-1 gap-3 p-5">
          <Field label={t('profile.defaultCanWork')}>
            <Select
              value={p.defaultCanWork}
              onChange={(e) => set('defaultCanWork', e.target.value as CanWork)}
            >
              {CAN_WORK.map((c) => (
                <option key={c} value={c}>
                  {t(`canWork.${c}`)}
                </option>
              ))}
            </Select>
          </Field>
          {p.workAuthorizations.length > 0 && (
            <div
              className="flex gap-2 text-xs font-medium text-slate-500 dark:text-slate-400"
              aria-hidden
            >
              <span className="w-56">{t('profile.rightsCountry')}</span>
              <span className="w-64">{t('profile.rightsRule')}</span>
            </div>
          )}
          {p.workAuthorizations.map((w, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <Combobox
                className="w-56"
                ariaLabel={t('profile.rightsCountry')}
                value={w.country}
                options={countryOptions.filter(
                  (o) => o.value === w.country || !usedCountries.has(o.value)
                )}
                onChange={(v) =>
                  set(
                    'workAuthorizations',
                    p.workAuthorizations.map((x, j) => (j === i ? { ...x, country: v } : x))
                  )
                }
              />
              <Select
                className="w-64"
                aria-label={`${t('profile.rightsRule')}: ${countryName(w.country)}`}
                value={w.canWork}
                onChange={(e) =>
                  set(
                    'workAuthorizations',
                    p.workAuthorizations.map((x, j) =>
                      j === i ? { ...x, canWork: e.target.value as CanWork } : x
                    )
                  )
                }
              >
                {CAN_WORK.map((c) => (
                  <option key={c} value={c}>
                    {t(`canWork.${c}`)}
                  </option>
                ))}
              </Select>
              {w.canWork === 'student_part_time' && (
                <Input
                  className="w-36"
                  type="number"
                  min={1}
                  max={60}
                  placeholder={t('profile.hoursCap')}
                  aria-label={t('profile.hoursCap')}
                  value={w.hoursCap ?? ''}
                  onChange={(e) =>
                    set(
                      'workAuthorizations',
                      p.workAuthorizations.map((x, j) =>
                        j === i
                          ? { ...x, hoursCap: e.target.value ? Number(e.target.value) : undefined }
                          : x
                      )
                    )
                  }
                />
              )}
              <Button
                variant="ghost"
                aria-label={t('common.remove')}
                onClick={() =>
                  set(
                    'workAuthorizations',
                    p.workAuthorizations.filter((_, j) => j !== i)
                  )
                }
              >
                <X className="size-4" aria-hidden />
              </Button>
            </div>
          ))}
          <div>
            <Button
              size="sm"
              onClick={() => {
                const next =
                  ALL_COUNTRIES.find((c) => c !== 'REMOTE' && !usedCountries.has(c)) ?? 'IT'
                set('workAuthorizations', [
                  ...p.workAuthorizations,
                  { country: next, canWork: 'full' }
                ])
              }}
            >
              <Plus className="size-4" aria-hidden />
              {t('profile.addCountry')}
            </Button>
          </div>
        </div>
      </Card>

      <div className="sticky bottom-0 -mx-8 -mb-6 mt-6 flex justify-end border-t border-slate-200 bg-slate-50/90 px-8 py-3 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90">
        <Button variant="primary" onClick={() => void save()}>
          {saved ? <Check className="size-4" aria-hidden /> : null}
          {saved ? t('common.saved') : t('profile.save')}
        </Button>
      </div>
    </div>
  )
}

function SavedAnswers() {
  const { t } = useTranslation()
  const { draft: p, setDraft, save, saved } = useProfileDraft()
  const questionOptions = useQuestionOptions()
  if (!p) return null
  const update = (answers: Profile['savedAnswers']): void =>
    setDraft({ ...p, savedAnswers: answers })
  return (
    <Card>
      <CardHeader
        title={t('answers.title')}
        description={t('answers.hint')}
        actions={
          <Button
            size="sm"
            onClick={() => update([...p.savedAnswers, { id: uid(), question: '', answer: '' }])}
          >
            <Plus className="size-4" aria-hidden />
            {t('common.add')}
          </Button>
        }
      />
      <div className="grid grid-cols-1 gap-4 p-5">
        {p.savedAnswers.length === 0 && (
          <p className="text-sm text-slate-500">{t('answers.empty')}</p>
        )}
        {p.savedAnswers.map((a) => (
          <div
            key={a.id}
            className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700"
          >
            <div className="flex gap-2">
              <Combobox
                className="flex-1"
                placeholder={t('answers.question')}
                ariaLabel={t('answers.question')}
                value={a.question}
                options={questionOptions}
                allowCustom
                onChange={(v) =>
                  update(p.savedAnswers.map((x) => (x.id === a.id ? { ...x, question: v } : x)))
                }
              />
              <Button
                variant="ghost"
                aria-label={t('common.remove')}
                onClick={() => update(p.savedAnswers.filter((x) => x.id !== a.id))}
              >
                <Trash2 className="size-4" aria-hidden />
              </Button>
            </div>
            <Textarea
              rows={2}
              placeholder={t('answers.answer')}
              value={a.answer}
              onChange={(e) =>
                update(
                  p.savedAnswers.map((x) => (x.id === a.id ? { ...x, answer: e.target.value } : x))
                )
              }
            />
          </div>
        ))}
        <div className="flex justify-end">
          <Button variant="primary" onClick={() => void save()}>
            {saved ? t('common.saved') : t('common.save')}
          </Button>
        </div>
      </div>
    </Card>
  )
}

function CvManager() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const cvs = useIpc('cv:list')
  const [label, setLabel] = useState('')
  const [paste, setPaste] = useState('')
  const [showPaste, setShowPaste] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const refresh = (): void => {
    void qc.invalidateQueries({ queryKey: ['cv:list'] })
    void qc.invalidateQueries({ queryKey: ['targets:list'] })
  }
  const run = async (name: string, fn: () => Promise<unknown>): Promise<void> => {
    setBusy(name)
    setError('')
    try {
      await fn()
      refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy('')
    }
  }
  return (
    <div className="grid grid-cols-1 gap-5">
      <Card>
        <CardHeader title={t('cv.add')} description={t('cv.addHint')} />
        <div className="grid grid-cols-1 gap-4 p-5">
          <Field label={t('cv.label')}>
            <Input
              placeholder={t('cv.labelPlaceholder')}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              loading={busy === 'file'}
              onClick={() =>
                void run('file', () =>
                  call('cv:importFile', { label: label || t('cv.untitled') }).then(() =>
                    setLabel('')
                  )
                )
              }
            >
              <Upload className="size-4" aria-hidden />
              {t('cv.importFile')}
            </Button>
            <Button onClick={() => setShowPaste(!showPaste)}>
              <FileText className="size-4" aria-hidden />
              {t('cv.pasteLatex')}
            </Button>
          </div>
          {showPaste && (
            <>
              <Textarea
                rows={10}
                className="font-mono text-xs"
                placeholder="\documentclass{...}"
                value={paste}
                onChange={(e) => setPaste(e.target.value)}
              />
              <div>
                <Button
                  variant="primary"
                  disabled={paste.length < 20}
                  loading={busy === 'paste'}
                  onClick={() =>
                    void run('paste', () =>
                      call('cv:importText', { label: label || t('cv.untitled'), text: paste }).then(
                        () => {
                          setPaste('')
                          setLabel('')
                          setShowPaste(false)
                        }
                      )
                    )
                  }
                >
                  {t('cv.import')}
                </Button>
              </div>
            </>
          )}
          {error && <Alert tone="red">{error}</Alert>}
        </div>
      </Card>
      {(cvs.data ?? []).length === 0 ? (
        <Card>
          <Empty title={t('cv.empty')}>{t('cv.emptyHint')}</Empty>
        </Card>
      ) : (
        cvs.data!.map((cv) => <CvCard key={cv.id} cv={cv} onChange={refresh} />)
      )}
    </div>
  )
}

function CvCard({ cv, onChange }: { cv: Cv; onChange: () => void }) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState<{ tone: 'red' | 'amber' | 'green'; text: string } | null>(null)
  const [showSource, setShowSource] = useState(false)
  const [source, setSource] = useState(cv.source)
  const run = async (name: string, fn: () => Promise<unknown>): Promise<void> => {
    setBusy(name)
    setMsg(null)
    try {
      await fn()
      onChange()
    } catch (e) {
      setMsg({ tone: 'red', text: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy('')
    }
  }
  const textOf = (id: string): string => {
    for (const s of cv.content.sections) {
      for (const l of s.lines) if (l.id === id) return l.text
      for (const e of s.entries) for (const b of e.bullets) if (b.id === id) return b.text
    }
    return ''
  }
  const bullets = cv.content.sections.reduce(
    (n, s) => n + s.lines.length + s.entries.reduce((m, e) => m + e.bullets.length, 0),
    0
  )
  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            {cv.label}
            <Badge>{cv.format.toUpperCase()}</Badge>
            {cv.review && (
              <Badge
                tone={cv.review.score >= 75 ? 'green' : cv.review.score >= 55 ? 'amber' : 'red'}
              >
                {t('cv.score', { score: cv.review.score })}
              </Badge>
            )}
          </span>
        }
        description={t('cv.stats', { sections: cv.content.sections.length, bullets })}
        actions={
          <>
            <Button
              size="sm"
              loading={busy === 'preview'}
              onClick={() =>
                void run('preview', async () => {
                  const r = await call('cv:preview', cv.id)
                  if (r.error)
                    setMsg({ tone: 'amber', text: t('cv.previewFallback', { error: r.error }) })
                  await call('app:openPath', r.path)
                })
              }
            >
              <FileText className="size-4" aria-hidden />
              {t('cv.preview')}
            </Button>
            <Button
              size="sm"
              loading={busy === 'review'}
              onClick={() => void run('review', () => call('cv:review', cv.id))}
            >
              <Sparkles className="size-4" aria-hidden />
              {cv.review ? t('cv.reviewAgain') : t('cv.review')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label={t('common.delete')}
              onClick={() =>
                void run('delete', async () => {
                  const r = await call('cv:delete', cv.id)
                  if (r.blockedBy.length)
                    setMsg({
                      tone: 'amber',
                      text: t('cv.deleteBlocked', { targets: r.blockedBy.join(', ') })
                    })
                })
              }
            >
              <Trash2 className="size-4" aria-hidden />
            </Button>
          </>
        }
      />
      <div className="grid grid-cols-1 gap-4 p-5">
        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {cv.content.sections.map((s) => (
            <div
              key={s.id}
              className="rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700"
            >
              <p className="mb-1 font-medium">{s.title}</p>
              <ul className="grid grid-cols-1 gap-0.5 text-xs text-slate-600 dark:text-slate-400">
                {s.entries.map((e) => (
                  <li key={e.id}>
                    {e.heading} {e.dates && <span className="text-slate-400">· {e.dates}</span>}
                  </li>
                ))}
                {s.lines.slice(0, 4).map((l) => (
                  <li key={l.id} className="truncate">
                    {l.text}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        {cv.review && (
          <div className="grid grid-cols-1 gap-3">
            <p className="text-sm text-slate-600 dark:text-slate-400">{cv.review.summary}</p>
            {cv.review.items.map((item) => (
              <div
                key={item.id}
                className="rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700"
              >
                <div className="mb-1 flex items-center gap-2">
                  <Badge tone={item.kind === 'fix' ? 'blue' : 'amber'}>
                    {t(`cv.kind.${item.kind}`)}
                  </Badge>
                  <span className="font-medium">{item.issue}</span>
                </div>
                {item.kind === 'fix' && textOf(item.target) && (
                  <p className="text-xs text-slate-500 line-through">{textOf(item.target)}</p>
                )}
                <p className="mt-1">{item.suggestion}</p>
                <div className="mt-2 flex gap-2">
                  {item.kind === 'fix' && textOf(item.target) && (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() =>
                        void run('fix', () =>
                          call('cv:applyFix', {
                            cvId: cv.id,
                            target: item.target,
                            text: item.suggestion
                          })
                        )
                      }
                    >
                      <Check className="size-3.5" aria-hidden />
                      {t('cv.accept')}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      void run('dismiss', () =>
                        call('cv:dismissFix', { cvId: cv.id, itemId: item.id })
                      )
                    }
                  >
                    {t('cv.dismiss')}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
        {cv.format === 'latex' && (
          <div>
            <Button size="sm" variant="ghost" onClick={() => setShowSource(!showSource)}>
              {showSource ? t('cv.hideSource') : t('cv.editSource')}
            </Button>
            {showSource && (
              <div className="mt-2 grid gap-2">
                <Textarea
                  rows={16}
                  className="font-mono text-xs"
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                />
                <div>
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={source === cv.source}
                    loading={busy === 'src'}
                    onClick={() => void run('src', () => call('cv:update', { id: cv.id, source }))}
                  >
                    {t('common.save')}
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Card>
  )
}

function TargetsManager() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const targets = useIpc('targets:list')
  const cvs = useIpc('cv:list')
  const [editing, setEditing] = useState<Partial<JobTarget> | null>(null)
  const refresh = (): void => void qc.invalidateQueries({ queryKey: ['targets:list'] })
  const { i18n } = useTranslation()
  const titleOptions = useTitleOptions()
  // Other standard titles in the same family, to widen the search with one click.
  const picked = findTitle(editing?.label ?? '')
  const related = picked
    ? JOB_TITLES.filter((x) => x.family === picked.family && x.id !== picked.id)
        .map((x) => titleName(x, i18n.language))
        .filter((n) => !(editing?.keywords ?? []).includes(n))
        .slice(0, 6)
    : []
  return (
    <div className="grid grid-cols-1 gap-5">
      <Card>
        <CardHeader
          title={t('targets.title')}
          description={t('targets.hint')}
          actions={
            <Button
              size="sm"
              variant="primary"
              onClick={() =>
                setEditing({
                  label: '',
                  keywords: [],
                  excludeKeywords: [],
                  cvId: cvs.data?.[0]?.id ?? null
                })
              }
            >
              <Plus className="size-4" aria-hidden />
              {t('targets.add')}
            </Button>
          }
        />
        {(targets.data ?? []).length === 0 && !editing ? (
          <Empty title={t('targets.empty')}>{t('targets.emptyHint')}</Empty>
        ) : (
          <ul>
            {(targets.data ?? []).map((tg) => (
              <li
                key={tg.id}
                className="flex items-center gap-4 border-b border-slate-100 px-5 py-3 last:border-0 dark:border-slate-800"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{tg.label}</p>
                  <p className="truncate text-xs text-slate-500">
                    {tg.keywords.join(', ')} · {t('targets.cv')}:{' '}
                    {cvs.data?.find((c) => c.id === tg.cvId)?.label ?? t('targets.noCv')}
                  </p>
                </div>
                <Button size="sm" variant="ghost" onClick={() => setEditing(tg)}>
                  {t('common.edit')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t('common.delete')}
                  onClick={() => void call('targets:delete', tg.id).then(refresh)}
                >
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {editing && (
        <Card>
          <CardHeader title={editing.id ? t('targets.edit') : t('targets.add')} />
          <div className="grid grid-cols-1 gap-4 p-5">
            <Field label={t('targets.label')} hint={t('targets.labelHint')}>
              <Combobox
                placeholder={t('targets.labelPlaceholder')}
                value={editing.label ?? ''}
                options={titleOptions}
                allowCustom
                onChange={(v) => setEditing({ ...editing, label: v })}
              />
            </Field>
            {related.length > 0 && (
              <div
                className="-mt-2 flex flex-wrap items-center gap-1.5"
                data-testid="related-titles"
              >
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {t('targets.related')}
                </span>
                {related.map((r) => (
                  <button
                    key={r}
                    type="button"
                    className="rounded-full border border-slate-300 px-2.5 py-0.5 text-xs hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                    onClick={() =>
                      setEditing({ ...editing, keywords: [...(editing.keywords ?? []), r] })
                    }
                  >
                    + {r}
                  </button>
                ))}
              </div>
            )}
            <Field label={t('targets.keywords')} hint={t('targets.keywordsHint')}>
              <TagPicker
                value={editing.keywords ?? []}
                onChange={(v) => setEditing({ ...editing, keywords: v })}
                suggestions={keywordOptionsFor(editing.label ?? '')}
                placeholder={t('targets.keywordsPlaceholder')}
              />
            </Field>
            <Field label={t('targets.exclude')}>
              <TagPicker
                value={editing.excludeKeywords ?? []}
                onChange={(v) => setEditing({ ...editing, excludeKeywords: v })}
                suggestions={EXCLUDE_OPTIONS}
                placeholder={t('targets.excludePlaceholder')}
              />
            </Field>
            <Field label={t('targets.cv')}>
              <Select
                value={editing.cvId ?? ''}
                onChange={(e) =>
                  setEditing({ ...editing, cvId: e.target.value ? Number(e.target.value) : null })
                }
              >
                <option value="">{t('targets.noCv')}</option>
                {(cvs.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setEditing(null)}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="primary"
                disabled={!editing.label?.trim()}
                onClick={() =>
                  void call('targets:save', {
                    id: editing.id,
                    label: editing.label!.trim(),
                    keywords: editing.keywords ?? [],
                    excludeKeywords: editing.excludeKeywords ?? [],
                    cvId: editing.cvId ?? null
                  }).then(() => {
                    setEditing(null)
                    refresh()
                  })
                }
              >
                {t('common.save')}
              </Button>
            </div>
          </div>
        </Card>
      )}
    </div>
  )
}
