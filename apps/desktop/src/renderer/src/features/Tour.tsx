import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Briefcase, ListChecks, Search, UserRound } from 'lucide-react'
import { Button } from '../components/ui'
import { useNav, type Page } from '../lib/nav'
import { useSaveSettings } from './SettingsPage'

const STEPS: { key: string; page: Page; icon: React.ReactNode }[] = [
  { key: 'profile', page: 'profile', icon: <UserRound className="size-5" aria-hidden /> },
  { key: 'search', page: 'search', icon: <Search className="size-5" aria-hidden /> },
  { key: 'results', page: 'results', icon: <Briefcase className="size-5" aria-hidden /> },
  { key: 'apply', page: 'applications', icon: <ListChecks className="size-5" aria-hidden /> }
]

/** Four-step first-run tour, shown once after the model is connected. */
export function Tour() {
  const { t } = useTranslation()
  const go = useNav((s) => s.go)
  const save = useSaveSettings()
  const [i, setI] = useState(0)
  const step = STEPS[i]!
  const last = i === STEPS.length - 1
  const finish = (page: Page): void => {
    void save({ tourDone: true })
    go(page)
  }
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-6 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        data-testid="tour"
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-700 dark:bg-slate-900"
      >
        <div className="mb-4 flex items-center justify-between">
          <div className="grid size-10 place-items-center rounded-xl bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100">
            {step.icon}
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {t('tour.progress', { n: i + 1, total: STEPS.length })}
          </span>
        </div>
        <h2 id="tour-title" className="font-display text-xl font-semibold tracking-tight">
          {t(`tour.${step.key}.title`)}
        </h2>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          {t(`tour.${step.key}.body`)}
        </p>
        <div className="mt-6 flex items-center gap-2">
          <Button variant="ghost" onClick={() => finish('profile')}>
            {t('tour.skip')}
          </Button>
          <div className="ml-auto flex gap-2">
            {i > 0 && <Button onClick={() => setI(i - 1)}>{t('tour.back')}</Button>}
            <Button
              variant="primary"
              autoFocus
              onClick={() => (last ? finish('profile') : setI(i + 1))}
            >
              {last ? t('tour.start') : t('tour.next')}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
