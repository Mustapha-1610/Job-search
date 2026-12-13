// Known lists behind the app's pickers. Values are stored in English (what
// application forms and the model read); labels follow the UI language.
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { JOB_TITLES, titleName } from '@shared/jobTitles'
import type { Option } from '../components/pickers'

const LANGUAGE_CODES = [
  'en',
  'fr',
  'it',
  'ar',
  'de',
  'es',
  'pt',
  'nl',
  'sv',
  'da',
  'no',
  'fi',
  'pl',
  'cs',
  'sk',
  'hu',
  'ro',
  'bg',
  'el',
  'hr',
  'sr',
  'sl',
  'uk',
  'ru',
  'tr',
  'he',
  'fa',
  'ur',
  'hi',
  'bn',
  'ta',
  'zh',
  'ja',
  'ko',
  'vi',
  'th',
  'id',
  'ms',
  'tl',
  'sw',
  'am',
  'ha',
  'yo',
  'ber',
  'ca',
  'eu',
  'gl',
  'ga',
  'lt',
  'lv',
  'et',
  'is',
  'mt',
  'sq',
  'mk',
  'bs',
  'ka',
  'hy',
  'az',
  'kk',
  'uz',
  'pa',
  'gu',
  'mr'
]

export function useLanguageOptions(): Option[] {
  const { i18n } = useTranslation()
  return useMemo(() => {
    const names = new Intl.DisplayNames([i18n.language], { type: 'language' })
    const en = new Intl.DisplayNames(['en'], { type: 'language' })
    const other = new Intl.DisplayNames(['fr', 'it'], { type: 'language' })
    return LANGUAGE_CODES.map((c) => {
      const english = en.of(c) ?? c
      return {
        value: english,
        label: names.of(c) ?? english,
        keywords: [c, english, other.of(c) ?? '']
      }
    }).sort((a, b) => a.label.localeCompare(b.label, i18n.language))
  }, [i18n.language])
}

const LEVELS = ['Native', 'C2', 'C1', 'B2', 'B1', 'A2', 'A1'] as const

export function useLevelOptions(): Option[] {
  const { t } = useTranslation()
  return LEVELS.map((l) => ({ value: l, label: t(`lists.level.${l}`), keywords: [l] }))
}

const NOTICE = ['None', '1 week', '2 weeks', '1 month', '2 months', '3 months'] as const
const NOTICE_KEYS: Record<(typeof NOTICE)[number], string> = {
  None: 'none',
  '1 week': 'w1',
  '2 weeks': 'w2',
  '1 month': 'm1',
  '2 months': 'm2',
  '3 months': 'm3'
}

export function useNoticeOptions(): Option[] {
  const { t } = useTranslation()
  return NOTICE.map((n) => ({ value: n, label: t(`lists.notice.${NOTICE_KEYS[n]}`) }))
}

export function useStartOptions(): Option[] {
  const { t } = useTranslation()
  return [
    { value: 'Immediately', label: t('lists.start.now') },
    { value: 'In 2 weeks', label: t('lists.start.w2') },
    { value: 'In 1 month', label: t('lists.start.m1') },
    { value: 'In 2 months', label: t('lists.start.m2') }
  ]
}

export function useSalaryOptions(): Option[] {
  const { t } = useTranslation()
  return [{ value: 'Negotiable', label: t('lists.salary.negotiable') }]
}

export function useLinkLabelOptions(): Option[] {
  const { t } = useTranslation()
  return [
    { value: 'LinkedIn', label: 'LinkedIn' },
    { value: 'GitHub', label: 'GitHub' },
    { value: 'GitLab', label: 'GitLab' },
    { value: 'Portfolio', label: t('lists.link.portfolio') },
    { value: 'Website', label: t('lists.link.website') },
    { value: 'Stack Overflow', label: 'Stack Overflow' },
    { value: 'Kaggle', label: 'Kaggle' },
    { value: 'Behance', label: 'Behance' },
    { value: 'Dribbble', label: 'Dribbble' },
    { value: 'Medium', label: 'Medium' },
    { value: 'X', label: 'X (Twitter)' }
  ]
}

const QUESTIONS = [
  'sponsorship',
  'authorized',
  'relocate',
  'remote',
  'start',
  'notice',
  'salary',
  'experience',
  'english',
  'french',
  'italian',
  'licence',
  'hours',
  'why'
] as const

/** Screening questions most application forms ask. */
export function useQuestionOptions(): Option[] {
  const { t, i18n } = useTranslation()
  const en = i18n.getFixedT('en')
  return QUESTIONS.map((q) => ({
    value: en(`lists.question.${q}`),
    label: t(`lists.question.${q}`),
    keywords: [en(`lists.question.${q}`)]
  }))
}

export function useTitleOptions(): Option[] {
  const { i18n } = useTranslation()
  return useMemo(
    () =>
      JOB_TITLES.map((jt) => ({
        value: titleName(jt, i18n.language),
        label: titleName(jt, i18n.language),
        keywords: [...Object.values(jt.names), ...jt.terms.slice(0, 6)]
      })),
    [i18n.language]
  )
}

const SKILLS = [
  'React',
  'TypeScript',
  'JavaScript',
  'Node.js',
  'Python',
  'Java',
  'C#',
  '.NET',
  'Go',
  'PHP',
  'Laravel',
  'Symfony',
  'Angular',
  'Vue',
  'Next.js',
  'Django',
  'Spring',
  'SQL',
  'PostgreSQL',
  'MongoDB',
  'AWS',
  'Azure',
  'GCP',
  'Docker',
  'Kubernetes',
  'Linux',
  'Flutter',
  'Swift',
  'Kotlin',
  'React Native',
  'GraphQL',
  'REST API',
  'Git',
  'CI/CD',
  'Zendesk',
  'Salesforce',
  'HubSpot',
  'Freshdesk',
  'Intercom',
  'Jira',
  'Excel',
  'CRM',
  'English',
  'French',
  'Italian',
  'Arabic',
  'German',
  'Spanish',
  'junior',
  'entry level',
  'graduate',
  'bilingual',
  'multilingual'
]

export const SKILL_OPTIONS: Option[] = SKILLS.map((s) => ({ value: s, label: s }))

const EXCLUDES = [
  'senior',
  'lead',
  'principal',
  'staff',
  'manager',
  'director',
  'head of',
  'architect',
  'unpaid',
  'commission only',
  'sales',
  'cold calling',
  'night shift',
  'weekend',
  'on call',
  'security clearance',
  'US citizens',
  'US only',
  'relocation',
  'driving licence',
  '10+ years',
  '5+ years',
  'German required',
  'Dutch',
  'Polish'
]

export const EXCLUDE_OPTIONS: Option[] = EXCLUDES.map((s) => ({ value: s, label: s }))

/** Search words for a target: the standard title's terms first, then all skills. */
export function keywordOptionsFor(label: string): Option[] {
  const l = label.toLowerCase()
  const jt = JOB_TITLES.find((x) => Object.values(x.names).some((n) => n.toLowerCase() === l))
  const terms = jt ? jt.terms : []
  return [
    ...terms.map((s) => ({ value: s, label: s })),
    ...SKILL_OPTIONS.filter((o) => !terms.includes(o.value))
  ]
}
