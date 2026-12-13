import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ExternalLink } from 'lucide-react'
import { ALL_COUNTRIES } from '@shared/countries'
import { googleJobsUrl, indeedUrl, linkedInUrl, type ExternalQuery } from '@shared/externalSearch'
import type { EmploymentType, PostedWithin, WorkMode } from '@shared/types'
import { Button, Card, CardHeader, Chip, Field, PageHeader } from '../components/ui'
import { Combobox } from '../components/pickers'
import { call, useIpc } from '../lib/api'
import { countryName } from '../lib/format'
import { useTitleOptions } from '../lib/lists'
import { AddJobByUrl } from './SourcesPage'

const MODES: WorkMode[] = ['remote', 'hybrid', 'onsite']
const TYPES: EmploymentType[] = ['full_time', 'part_time', 'internship', 'contract']
const POSTED: PostedWithin[] = ['1d', '3d', '7d', '14d', '30d', 'any']

/**
 * LinkedIn and Indeed forbid automated reading, so the app only opens a
 * ready-made search there; the user pastes back the jobs they like.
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
              <Button variant="primary" disabled={!shownTitle} onClick={() => open(linkedInUrl(q))}>
                <ExternalLink className="size-4" aria-hidden />
                {t('external.open', { site: 'LinkedIn' })}
              </Button>
              <Button variant="primary" disabled={!shownTitle} onClick={() => open(indeedUrl(q))}>
                <ExternalLink className="size-4" aria-hidden />
                {t('external.open', { site: 'Indeed' })}
              </Button>
              <Button disabled={!shownTitle} onClick={() => open(googleJobsUrl(q))}>
                <ExternalLink className="size-4" aria-hidden />
                {t('external.open', { site: 'Google Jobs' })}
              </Button>
            </div>
          </div>
        </Card>
        <AddJobByUrl startOpen />
      </div>
    </div>
  )
}
