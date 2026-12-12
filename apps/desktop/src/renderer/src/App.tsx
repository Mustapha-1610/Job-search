import { useEffect, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Bookmark,
  Briefcase,
  Globe2,
  ListChecks,
  Loader2,
  Search,
  Settings,
  UserRound
} from 'lucide-react'
import { Button, Card } from './components/ui'
import { useIpc } from './lib/api'
import { cn } from './lib/cn'
import { useNav, type Page } from './lib/nav'
import { ApplicationsPage } from './features/ApplicationsPage'
import { ProfilePage } from './features/ProfilePage'
import { ResultsPage, SavedPage } from './features/ResultsPage'
import { SearchPage } from './features/SearchPage'
import { SettingsPage, ModelSettings, useSaveSettings } from './features/SettingsPage'
import { SourcesPage } from './features/SourcesPage'
import i18n from './i18n'

const NAV: { page: Page; icon: ReactNode }[] = [
  { page: 'search', icon: <Search className="size-4" aria-hidden /> },
  { page: 'results', icon: <Briefcase className="size-4" aria-hidden /> },
  { page: 'saved', icon: <Bookmark className="size-4" aria-hidden /> },
  { page: 'applications', icon: <ListChecks className="size-4" aria-hidden /> },
  { page: 'sources', icon: <Globe2 className="size-4" aria-hidden /> },
  { page: 'profile', icon: <UserRound className="size-4" aria-hidden /> },
  { page: 'settings', icon: <Settings className="size-4" aria-hidden /> }
]

function useThemeAndLanguage(): boolean {
  const settings = useIpc('settings:get')
  const s = settings.data
  useEffect(() => {
    if (!s) return
    if (i18n.language !== s.uiLanguage) void i18n.changeLanguage(s.uiLanguage)
    document.documentElement.lang = s.uiLanguage
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = (): void => {
      const dark = s.theme === 'dark' || (s.theme === 'system' && media.matches)
      document.documentElement.classList.toggle('dark', dark)
    }
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [s])
  return !!s
}

function StatusPill() {
  const { t } = useTranslation()
  const go = useNav((s) => s.go)
  const status = useIpc('search:status', undefined, { refetchInterval: 1500 })
  const apps = useIpc('apply:list', undefined, { refetchInterval: 3000 })
  const s = status.data
  const review = (apps.data ?? []).filter((a) => a.status === 'needs_review').length
  const working = (apps.data ?? []).filter(
    (a) => a.status === 'generating' || a.status === 'draft'
  ).length
  return (
    <div className="flex items-center gap-3 text-xs">
      {s && (s.state === 'searching' || s.state === 'ranking') && (
        <button
          onClick={() => go('search')}
          className="inline-flex items-center gap-1.5 rounded-full bg-accent-50 px-3 py-1 text-accent-700 dark:bg-accent-700/30 dark:text-accent-100"
        >
          <Loader2 className="size-3 animate-spin" aria-hidden />
          {s.state === 'searching'
            ? t('top.searching')
            : t('top.ranking', { done: s.ranked, total: s.toRank })}
        </button>
      )}
      {working > 0 && (
        <button
          onClick={() => go('applications')}
          className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1 text-blue-700 dark:bg-blue-900/30 dark:text-blue-200"
        >
          <Loader2 className="size-3 animate-spin" aria-hidden />
          {t('top.preparing', { count: working })}
        </button>
      )}
      {review > 0 && (
        <button
          onClick={() => go('applications')}
          className="rounded-full bg-amber-50 px-3 py-1 text-amber-800 dark:bg-amber-900/30 dark:text-amber-200"
        >
          {t('top.review', { count: review })}
        </button>
      )}
    </div>
  )
}

function Onboarding() {
  const { t } = useTranslation()
  const save = useSaveSettings()
  const go = useNav((s) => s.go)
  const finish = (page: Page): void => {
    void save({ onboardingDone: true }).then(() => go(page))
  }
  return (
    <div className="mx-auto grid max-w-3xl gap-5 py-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t('onboarding.title')}</h1>
        <p className="mt-1 text-slate-600 dark:text-slate-400">{t('onboarding.subtitle')}</p>
      </div>
      <ol className="grid grid-cols-1 gap-2 text-sm text-slate-700 dark:text-slate-300">
        <li>1. {t('onboarding.step1')}</li>
        <li>2. {t('onboarding.step2')}</li>
        <li>3. {t('onboarding.step3')}</li>
      </ol>
      <ModelSettings />
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <p className="text-sm text-slate-600 dark:text-slate-400">{t('onboarding.next')}</p>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => finish('search')}>
              {t('onboarding.skip')}
            </Button>
            <Button variant="primary" onClick={() => finish('profile')}>
              {t('onboarding.continue')}
            </Button>
          </div>
        </div>
      </Card>
    </div>
  )
}

export function App(): React.JSX.Element {
  const { t } = useTranslation()
  const ready = useThemeAndLanguage()
  const settings = useIpc('settings:get')
  const page = useNav((s) => s.page)
  const go = useNav((s) => s.go)
  const apps = useIpc('apply:list', undefined, { refetchInterval: 3000 })
  const reviewCount = (apps.data ?? []).filter((a) => a.status === 'needs_review').length

  if (!ready) return <div className="h-full" />
  const onboarding = !settings.data?.onboardingDone

  return (
    <div className="flex h-full">
      <aside className="flex w-56 shrink-0 flex-col border-r border-slate-200 bg-white px-3 py-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-6 flex items-center gap-2 px-3">
          <div className="grid grid-cols-1 size-7 place-items-center rounded-lg bg-accent-600 text-white">
            <Briefcase className="size-4" aria-hidden />
          </div>
          <span className="text-base font-semibold tracking-tight">{t('app.name')}</span>
        </div>
        <nav className="flex flex-col gap-0.5" aria-label={t('nav.label')}>
          {NAV.map((n) => (
            <button
              key={n.page}
              data-testid={`nav-${n.page}`}
              onClick={() => go(n.page)}
              className={cn(
                'flex items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition-colors',
                page === n.page && !onboarding
                  ? 'bg-accent-50 font-medium text-accent-700 dark:bg-accent-700/25 dark:text-accent-100'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
              )}
            >
              {n.icon}
              <span className="flex-1">{t(`nav.${n.page}`)}</span>
              {n.page === 'applications' && reviewCount > 0 && (
                <span className="rounded-full bg-amber-100 px-1.5 text-xs text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">
                  {reviewCount}
                </span>
              )}
            </button>
          ))}
        </nav>
        <div className="mt-auto px-3 text-xs text-slate-400">{t('app.localNote')}</div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center justify-end border-b border-slate-200 bg-white/70 px-6 backdrop-blur dark:border-slate-800 dark:bg-slate-900/70">
          <StatusPill />
        </header>
        <main className="scroll-thin min-h-0 flex-1 overflow-y-auto px-8 py-6" data-testid="page">
          {onboarding ? (
            <Onboarding />
          ) : (
            <>
              {page === 'search' && <SearchPage />}
              {page === 'results' && <ResultsPage />}
              {page === 'saved' && <SavedPage />}
              {page === 'applications' && <ApplicationsPage />}
              {page === 'sources' && <SourcesPage />}
              {page === 'profile' && <ProfilePage />}
              {page === 'settings' && <SettingsPage />}
            </>
          )}
        </main>
      </div>
    </div>
  )
}
