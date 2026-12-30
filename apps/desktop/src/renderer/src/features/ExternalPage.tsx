import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { ClipboardPaste, ExternalLink } from 'lucide-react'
import { ALL_COUNTRIES } from '@shared/countries'
import { externalSites, type ExternalQuery } from '@shared/externalSearch'
import type { EmploymentType, PostedWithin, WorkMode } from '@shared/types'
import {
  Alert,
  Button,
  Card,
  CardHeader,
  Chip,
  Field,
  PageHeader,
  Textarea
} from '../components/ui'
import { Combobox } from '../components/pickers'
import { call, useIpc } from '../lib/api'
import { countryName } from '../lib/format'
import { useTitleOptions } from '../lib/lists'
import { useNav } from '../lib/nav'
import { AddJobByUrl } from './SourcesPage'

const MODES: WorkMode[] = ['remote', 'hybrid', 'onsite']
const TYPES: EmploymentType[] = ['full_time', 'part_time', 'internship', 'contract']
const POSTED: PostedWithin[] = ['1d', '3d', '7d', '14d', '30d', 'any']

/**
 * LinkedIn, Indeed and similar sites forbid automated reading, so the app only
 * opens a ready-made search there; the user copies back the results page or the
 * jobs they like.
 */
export function ExternalPage() {
  const { t } = useTranslation()
  const targets = useIpc('targets:list')
  const titleOptions = useTitleOptions()
  const [title, setTitle] = useState('')
  const [country, setCountry] = useState('IT')
  const [modes, setModes] = useState<WorkMode[]>([])
  const [types, setTypes] = useState<EmploymentType[]>([])
  const [posted, setPosted] = useState<PostedWithin>('7d')
  const shownTitle = title || targets.data?.[0]?.label || ''
  const en = useMemo(() => new Intl.DisplayNames(['en'], { type: 'region' }), [])
  const countryOptions = ALL_COUNTRIES.map((c) => ({
    value: c,
    label: countryName(c),
    keywords: c === 'REMOTE' ? ['remote', 'worldwide'] : [c, en.of(c) ?? '']
  }))
  const q: ExternalQuery = {
    title: shownTitle,
    country,
    countryName: country === 'REMOTE' ? '' : (en.of(country) ?? country),
    workModes: modes,
    employmentTypes: types,
    postedWithin: posted
  }
  const toggle = <T,>(list: T[], v: T): T[] =>
    list.includes(v) ? list.filter((x) => x !== v) : [...list, v]
  const open = (url: string): void => void call('app:openExternal', url)
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title={t('external.title')} description={t('external.subtitle')} />
      <div className="grid grid-cols-1 gap-5">
        <Card>
          <CardHeader title={t('external.searchTitle')} description={t('external.searchHint')} />
          <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-2">
            <Field label={t('external.jobTitle')}>
              <Combobox
                value={shownTitle}
                options={[
                  ...(targets.data ?? []).map((x) => ({ value: x.label, label: x.label })),
                  ...titleOptions.filter((o) => !targets.data?.some((x) => x.label === o.value))
                ]}
                allowCustom
                onChange={setTitle}
              />
            </Field>
            <Field label={t('external.country')}>
              <Combobox value={country} options={countryOptions} onChange={setCountry} />
            </Field>
            <Field label={t('search.workMode')}>
              <div className="flex flex-wrap gap-2">
                {MODES.map((m) => (
                  <Chip
                    key={m}
                    active={modes.includes(m)}
                    onClick={() => setModes(toggle(modes, m))}
                  >
                    {t(`workMode.${m}`)}
                  </Chip>
                ))}
              </div>
            </Field>
            <Field label={t('search.employmentType')}>
              <div className="flex flex-wrap gap-2">
                {TYPES.map((e) => (
                  <Chip
                    key={e}
                    active={types.includes(e)}
                    onClick={() => setTypes(toggle(types, e))}
                  >
                    {t(`employment.${e}`)}
                  </Chip>
                ))}
              </div>
            </Field>
            <Field label={t('search.postedWithin')} className="md:col-span-2">
              <div className="flex flex-wrap gap-2">
                {POSTED.map((p) => (
                  <Chip key={p} active={posted === p} onClick={() => setPosted(p)}>
                    {t(`posted.${p}`)}
                  </Chip>
                ))}
              </div>
            </Field>
            <div className="flex flex-wrap gap-2 md:col-span-2">
              {externalSites(q).map((site, i) => (
                <Button
                  key={site.name}
                  variant={i < 2 ? 'primary' : undefined}
                  disabled={!shownTitle}
                  onClick={() => open(site.url)}
                >
                  <ExternalLink className="size-4" aria-hidden />
                  {t('external.open', { site: site.name })}
                </Button>
              ))}
            </div>
          </div>
        </Card>
        <PasteImport />
        <AddJobByUrl startOpen />
      </div>
    </div>
  )
}

/** Imports every job of a results page or alert email the user copied. */
function PasteImport() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const go = useNav((s) => s.go)
  const [text, setText] = useState('')
  // The clipboard's HTML carries the links the plain text lacks.
  const [html, setHtml] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ tone: 'green' | 'amber' | 'red'; text: string } | null>(null)
  const run = async (): Promise<void> => {
    setBusy(true)
    setNote(null)
    try {
      const r = await call('jobs:importPasted', { text, html })
      void qc.invalidateQueries({ queryKey: ['search:results'] })
      setNote({
        tone: r.found ? 'green' : 'amber',
        text: r.found
          ? [
              t('paste.done', { count: r.found, added: r.added }),
              r.truncated ? t('paste.truncated') : ''
            ]
              .filter(Boolean)
              .join(' ')
          : t('paste.none')
      })
      if (r.found) {
        setText('')
        setHtml('')
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      setNote({ tone: 'red', text: msg === 'noModel' ? t('apply.error.noModel') : msg })
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card>
      <CardHeader title={t('paste.title')} description={t('paste.hint')} />
      <div className="grid grid-cols-1 gap-4 p-5">
        <ol className="grid list-decimal gap-1 pl-5 text-sm text-slate-600 dark:text-slate-400">
          <li>{t('paste.step1')}</li>
          <li>{t('paste.step2')}</li>
          <li>{t('paste.step3')}</li>
        </ol>
        <Field label={t('paste.field')}>
          <Textarea
            rows={7}
            value={text}
            onPaste={(e) => {
              const copied = e.clipboardData.getData('text/html')
              // A second paste adds to the first, so several pages can go in at once.
              const plain = e.clipboardData.getData('text/plain')
              const escaped = plain.replace(/&/g, '&amp;').replace(/</g, '&lt;')
              setHtml((h) => (copied || h ? `${h}\n${copied || `<pre>${escaped}</pre>`}` : ''))
            }}
            onChange={(e) => {
              setText(e.target.value)
              if (!e.target.value.trim()) setHtml('')
            }}
          />
        </Field>
        {note && <Alert tone={note.tone}>{note.text}</Alert>}
        <div className="flex justify-end gap-2">
          {note?.tone === 'green' && (
            <Button onClick={() => go('results')}>{t('search.seeResults')}</Button>
          )}
          <Button
            variant="primary"
            loading={busy}
            disabled={text.trim().length < 20}
            onClick={() => void run()}
          >
            <ClipboardPaste className="size-4" aria-hidden />
            {t('paste.import')}
          </Button>
        </div>
      </div>
    </Card>
  )
}
