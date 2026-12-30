import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Cpu, ExternalLink, Plug, Radar } from 'lucide-react'
import type { AiSettings, AppSettings, ProviderId } from '@shared/types'
import {
  Alert,
  Button,
  Card,
  CardHeader,
  Field,
  Input,
  PageHeader,
  Select,
  Switch
} from '../components/ui'
import type { IpcResponse } from '@shared/ipc'
import { Combobox } from '../components/pickers'
import { call, useIpc } from '../lib/api'

/** Language names are shown in their own language, so they are not translated. */
const LANGUAGES = [
  ['en', 'English'],
  ['fr', 'Français']
] as const

export function useSaveSettings() {
  const qc = useQueryClient()
  return async (patch: Partial<AppSettings>): Promise<AppSettings> => {
    const res = await call('settings:save', patch as Record<string, unknown>)
    qc.setQueryData(['settings:get', null], res)
    return res
  }
}

export function SettingsPage() {
  const { t } = useTranslation()
  const settings = useIpc('settings:get')
  const info = useIpc('app:info')
  const save = useSaveSettings()
  const s = settings.data
  if (!s) return null
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title={t('settings.title')} />
      <div className="grid grid-cols-1 gap-5">
        <ModelSettings />
        {s.ai && s.ai.provider !== 'claude' && <PreRankCard settings={s} />}
        <Card>
          <CardHeader title={t('settings.applying')} />
          <div className="grid grid-cols-1 gap-5 p-5">
            <Switch
              checked={s.applyInApp}
              onChange={(v) => void save({ applyInApp: v })}
              label={t('settings.applyInApp')}
              description={t('settings.applyInAppHint')}
            />
            {s.applyInApp && (
              <>
                <Switch
                  checked={s.reviewBeforeSend}
                  onChange={(v) => void save({ reviewBeforeSend: v })}
                  label={t('settings.review')}
                  description={t('settings.reviewHint')}
                />
                {!s.reviewBeforeSend && (
                  <Alert tone="amber">{t('settings.reviewOffWarning')}</Alert>
                )}
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <Field label={t('settings.tone')}>
                    <Select
                      value={s.letterTone}
                      onChange={(e) =>
                        void save({ letterTone: e.target.value as AppSettings['letterTone'] })
                      }
                    >
                      {(['formal', 'neutral', 'warm'] as const).map((v) => (
                        <option key={v} value={v}>
                          {t(`settings.toneOpt.${v}`)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label={t('settings.length')}>
                    <Select
                      value={s.letterLength}
                      onChange={(e) =>
                        void save({ letterLength: e.target.value as AppSettings['letterLength'] })
                      }
                    >
                      {(['short', 'standard'] as const).map((v) => (
                        <option key={v} value={v}>
                          {t(`settings.lengthOpt.${v}`)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
              </>
            )}
          </div>
        </Card>
        <Card>
          <CardHeader title={t('settings.appearance')} />
          <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-2">
            <Field label={t('settings.language')}>
              <Select
                value={s.uiLanguage}
                onChange={(e) =>
                  void save({ uiLanguage: e.target.value as AppSettings['uiLanguage'] })
                }
              >
                {LANGUAGES.map(([code, name]) => (
                  <option key={code} value={code}>
                    {name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('settings.theme')}>
              <Select
                value={s.theme}
                onChange={(e) => void save({ theme: e.target.value as AppSettings['theme'] })}
              >
                {(['system', 'light', 'dark'] as const).map((v) => (
                  <option key={v} value={v}>
                    {t(`settings.themeOpt.${v}`)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        </Card>
        <UpdatesCard />
        <Card>
          <CardHeader title={t('settings.privacyTitle')} />
          <div className="grid grid-cols-1 gap-4 p-5 text-sm text-slate-600 dark:text-slate-400">
            <p>{t('settings.privacy')}</p>
            <ul className="list-disc space-y-1 pl-5">
              <li>{t('settings.privacyLocal')}</li>
              <li>{t('settings.privacyModel')}</li>
              <li>{t('settings.privacySources')}</li>
              <li>{t('settings.privacyNoTracking')}</li>
            </ul>
            <Switch
              checked={s.crashReports}
              onChange={(v) => void save({ crashReports: v })}
              label={t('settings.crashReports')}
              description={t('settings.crashReportsHint')}
            />
            {info.data && (
              <div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void call('app:openPath', info.data!.dataDir)}
                >
                  {t('settings.openData')}
                </Button>
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  )
}

const CLAUDE_CODE_SETUP = 'https://code.claude.com/docs/en/setup'

/** Whether Claude Code is ready on this computer, and how much web research a search does. */
function ClaudePanel() {
  const { t } = useTranslation()
  const settings = useIpc('settings:get')
  const status = useIpc('ai:claudeStatus')
  const save = useSaveSettings()
  const st = status.data
  const state = !st ? 'checking' : !st.installed ? 'missing' : !st.signedIn ? 'signedOut' : 'ready'
  return (
    <div className="grid grid-cols-1 gap-4" data-testid="claude-panel">
      <Alert tone={state === 'ready' ? 'green' : state === 'checking' ? 'blue' : 'amber'}>
        <p>{t(`claude.${state}`)}</p>
        {(state === 'missing' || state === 'signedOut') && (
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void call('app:openExternal', CLAUDE_CODE_SETUP)}>
              <ExternalLink className="size-3.5" aria-hidden />
              {t('claude.openGuide')}
            </Button>
            <Button size="sm" loading={status.isFetching} onClick={() => void status.refetch()}>
              {t('claude.checkAgain')}
            </Button>
          </div>
        )}
      </Alert>
      {settings.data && (
        <Field label={t('claude.depth')} hint={t('claude.depthHint')}>
          <Select
            value={settings.data.claudeSearchDepth}
            onChange={(e) =>
              void save({ claudeSearchDepth: e.target.value as AppSettings['claudeSearchDepth'] })
            }
          >
            {(['quick', 'normal', 'deep'] as const).map((d) => (
              <option key={d} value={d}>
                {t(`claude.depthOpt.${d}`)}
              </option>
            ))}
          </Select>
        </Field>
      )}
    </div>
  )
}

const EMBED_SUGGESTIONS = ['embeddinggemma', 'qwen3-embedding:0.6b', 'bge-m3', 'nomic-embed-text']

/** Optional embedding model that pre-scores jobs so the main model grades fewer. */
function PreRankCard({ settings }: { settings: AppSettings }) {
  const { t } = useTranslation()
  const save = useSaveSettings()
  const ai = settings.ai
  const [model, setModel] = useState(settings.preRankModel)
  const [strict, setStrict] = useState(settings.preRankStrictness)
  const [busy, setBusy] = useState<'' | 'pull' | 'test'>('')
  const [note, setNote] = useState<{ tone: 'green' | 'red'; text: string } | null>(null)
  const models = useIpc('ai:models', ai?.baseUrl || 'http://127.0.0.1:11434/v1', {
    enabled: !!ai && ai.provider === 'ollama'
  })
  const installed = (models.data ?? []).map((m) => m.replace(/:latest$/, ''))
  const options = [
    ...new Set([...installed.filter((m) => /embed|bge|e5|minilm/i.test(m)), ...EMBED_SUGGESTIONS])
  ].map((m) => ({
    value: m,
    label: m,
    hint: installed.includes(m) ? t('prerank.installed') : undefined
  }))
  const run = async (kind: 'pull' | 'test', fn: () => Promise<string>): Promise<void> => {
    setBusy(kind)
    setNote(null)
    try {
      setNote({ tone: 'green', text: await fn() })
    } catch (e) {
      setNote({ tone: 'red', text: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy('')
    }
  }
  return (
    <Card>
      <CardHeader title={t('prerank.title')} description={t('prerank.hint')} />
      <div className="grid grid-cols-1 gap-4 p-5">
        <Field label={t('prerank.model')} hint={t('prerank.modelHint')}>
          <div className="flex flex-wrap gap-2">
            <Combobox
              className="min-w-64 flex-1"
              value={model}
              options={options}
              allowCustom
              placeholder={t('prerank.off')}
              onChange={(v) => setModel(v)}
            />
            {ai?.provider === 'ollama' && model && !installed.includes(model) && (
              <Button
                loading={busy === 'pull'}
                onClick={() =>
                  void run('pull', async () => {
                    await call('ai:pullModel', model)
                    void models.refetch()
                    return t('prerank.pulled', { model })
                  })
                }
              >
                {t('prerank.pull')}
              </Button>
            )}
            <Button
              disabled={!model}
              loading={busy === 'test'}
              onClick={() =>
                void run('test', async () => {
                  const r = await call('ai:testEmbed', model)
                  return t('prerank.ok', { ms: r.ms, dims: r.dims })
                })
              }
            >
              {t('prerank.test')}
            </Button>
          </div>
        </Field>
        <Field
          label={t('prerank.strictness', { value: strict })}
          hint={t('prerank.strictnessHint')}
        >
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={strict}
            onChange={(e) => setStrict(Number(e.target.value))}
            className="w-full"
          />
        </Field>
        <div className="flex justify-between text-xs text-slate-500" aria-hidden>
          <span>{t('prerank.loose')}</span>
          <span>{t('prerank.strict')}</span>
        </div>
        {note && <Alert tone={note.tone}>{note.text}</Alert>}
        <div className="flex justify-end gap-2">
          {settings.preRankModel && (
            <Button
              variant="ghost"
              onClick={() => {
                setModel('')
                void save({ preRankModel: '' })
              }}
            >
              {t('prerank.turnOff')}
            </Button>
          )}
          <Button
            variant="primary"
            disabled={model === settings.preRankModel && strict === settings.preRankStrictness}
            onClick={() => void save({ preRankModel: model.trim(), preRankStrictness: strict })}
          >
            {t('common.save')}
          </Button>
        </div>
      </div>
    </Card>
  )
}

function UpdatesCard() {
  const { t } = useTranslation()
  const settings = useIpc('settings:get')
  const status = useIpc('update:status', undefined, { refetchInterval: 2000 })
  const save = useSaveSettings()
  const [checking, setChecking] = useState(false)
  const u = status.data
  if (!u || !settings.data) return null
  return (
    <Card>
      <CardHeader title={t('settings.updates')} />
      <div className="grid grid-cols-1 gap-4 p-5">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="font-medium">{t('settings.version', { version: u.version })}</span>
          <span className="text-slate-600 dark:text-slate-400" data-testid="update-state">
            {t(`settings.update.${u.state}`, { next: u.next ?? '', percent: u.percent ?? 0 })}
          </span>
          <div className="ml-auto flex gap-2">
            {u.state === 'ready' ? (
              <Button size="sm" onClick={() => void call('update:install')}>
                {t('settings.updateRestart')}
              </Button>
            ) : (
              <Button
                size="sm"
                variant="secondary"
                disabled={checking || u.state === 'checking' || u.state === 'downloading'}
                onClick={async () => {
                  setChecking(true)
                  try {
                    await call('update:check')
                    await status.refetch()
                  } finally {
                    setChecking(false)
                  }
                }}
              >
                {t('settings.updateCheck')}
              </Button>
            )}
          </div>
        </div>
        {u.state === 'error' && u.message && <Alert tone="amber">{u.message}</Alert>}
        <Switch
          checked={settings.data.autoUpdate}
          onChange={(v) => void save({ autoUpdate: v })}
          label={t('settings.autoUpdate')}
          description={t('settings.autoUpdateHint')}
        />
      </div>
    </Card>
  )
}

export function ModelSettings({ onDone }: { onDone?: () => void }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const presets = useIpc('ai:presets')
  const settings = useIpc('settings:get')
  const hardware = useIpc('ai:hardware')
  const [editedAi, setAi] = useState<AiSettings | null>(null)
  const [apiKey, setApiKey] = useState('')
  const [models, setModels] = useState<string[]>([])
  const [discovered, setDiscovered] = useState<
    { provider: string; baseUrl: string; models: string[] }[] | null
  >(null)
  const [busy, setBusy] = useState('')
  const [test, setTest] = useState<IpcResponse<'ai:test'> | null>(null)
  const [error, setError] = useState('')
  const first = presets.data?.[0]
  const ai: AiSettings | null =
    editedAi ??
    settings.data?.ai ??
    (first
      ? {
          provider: first.id as ProviderId,
          model: first.suggestedModels[0] ?? '',
          baseUrl: first.defaultBaseUrl,
          tier: first.kind === 'local' ? 'small' : 'large',
          temperature: 0.3
        }
      : null)
  const hasKey = useIpc('ai:hasKey', ai?.provider ?? 'none', { enabled: !!ai })

  if (!ai || !presets.data) return null
  const preset = presets.data.find((p) => p.id === ai.provider)!
  const choose = (id: string): void => {
    const p = presets.data!.find((x) => x.id === id)!
    setAi({
      ...ai,
      provider: id as ProviderId,
      baseUrl: p.defaultBaseUrl,
      model: p.suggestedModels[0] ?? '',
      tier: p.kind === 'local' ? 'small' : 'large'
    })
    setApiKey('')
    setModels([])
    setTest(null)
  }
  const run = async (name: string, fn: () => Promise<void>): Promise<void> => {
    setBusy(name)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy('')
    }
  }
  const saveAndTest = (): Promise<void> =>
    run('test', async () => {
      const res = await call('ai:saveConfig', { ai, apiKey: apiKey ? apiKey : null })
      qc.setQueryData(['settings:get', null], res)
      setApiKey('')
      void qc.invalidateQueries({ queryKey: ['ai:hasKey'] })
      const r = await call('ai:test')
      setTest(r)
      if (r.ok) onDone?.()
    })

  return (
    <Card>
      <CardHeader title={t('model.title')} description={t('model.hint')} />
      <div className="grid grid-cols-1 gap-4 p-5">
        {preset.kind === 'local' && hardware.data && (
          <Alert tone="blue">
            <span className="inline-flex items-start gap-2">
              <Cpu className="mt-0.5 size-4 shrink-0" aria-hidden />
              {t('model.hardware', { ram: hardware.data.ramGb })}{' '}
              {t(`model.rec.${hardware.data.recommendation}`)}
            </span>
          </Alert>
        )}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Field label={t('model.provider')}>
            <Select value={ai.provider} onChange={(e) => choose(e.target.value)}>
              <optgroup label={t('model.subscription')}>
                {presets.data
                  .filter((p) => p.kind === 'subscription')
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </optgroup>
              <optgroup label={t('model.local')}>
                {presets.data
                  .filter((p) => p.kind === 'local')
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </optgroup>
              <optgroup label={t('model.hosted')}>
                {presets.data
                  .filter((p) => p.kind === 'hosted')
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </optgroup>
            </Select>
          </Field>
          <Field
            label={t('model.model')}
            hint={
              preset.suggestedModels.length
                ? t('model.suggested', { list: preset.suggestedModels.join(', ') })
                : undefined
            }
          >
            <Combobox
              value={ai.model}
              options={[...new Set([...models, ...preset.suggestedModels])].map((m) => ({
                value: m,
                label: m
              }))}
              allowCustom
              onChange={(v) => setAi({ ...ai, model: v })}
            />
          </Field>
          {(preset.kind === 'local' ||
            ai.provider === 'custom' ||
            ai.provider === 'openrouter') && (
            <Field label={t('model.baseUrl')}>
              <div className="flex gap-2">
                <Input
                  value={ai.baseUrl}
                  onChange={(e) => setAi({ ...ai, baseUrl: e.target.value })}
                />
                {preset.kind === 'local' && (
                  <Button
                    loading={busy === 'models'}
                    onClick={() =>
                      void run('models', async () => setModels(await call('ai:models', ai.baseUrl)))
                    }
                  >
                    {t('model.listModels')}
                  </Button>
                )}
              </div>
            </Field>
          )}
          {preset.needsKey && (
            <Field
              label={t('model.apiKey')}
              hint={hasKey.data ? t('model.keyStored') : t('model.keyHint')}
            >
              <div className="flex gap-2">
                <Input
                  type="password"
                  autoComplete="off"
                  placeholder={hasKey.data ? '••••••••' : ''}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                />
                {preset.keyUrl && (
                  <Button
                    variant="ghost"
                    aria-label={t('model.getKey')}
                    onClick={() => void call('app:openExternal', preset.keyUrl!)}
                  >
                    <ExternalLink className="size-4" aria-hidden />
                  </Button>
                )}
              </div>
            </Field>
          )}
          {preset.kind !== 'subscription' && (
            <Field label={t('model.tier')} hint={t('model.tierHint')}>
              <Select
                value={ai.tier}
                onChange={(e) => setAi({ ...ai, tier: e.target.value as AiSettings['tier'] })}
              >
                <option value="small">{t('model.tierSmall')}</option>
                <option value="large">{t('model.tierLarge')}</option>
              </Select>
            </Field>
          )}
        </div>
        {preset.kind === 'subscription' && <ClaudePanel />}
        {models.length > 0 && (
          <p className="text-xs text-slate-500">{t('model.found', { count: models.length })}</p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="primary"
            loading={busy === 'test'}
            disabled={!ai.model}
            onClick={() => void saveAndTest()}
          >
            <Plug className="size-4" aria-hidden />
            {t('model.saveTest')}
          </Button>
          {preset.kind === 'local' && (
            <Button
              loading={busy === 'discover'}
              onClick={() =>
                void run('discover', async () => setDiscovered(await call('ai:discover')))
              }
            >
              <Radar className="size-4" aria-hidden />
              {t('model.discover')}
            </Button>
          )}
        </div>
        {discovered && (
          <div className="grid grid-cols-1 gap-2 text-sm">
            {discovered.length === 0 && <p className="text-slate-500">{t('model.noneFound')}</p>}
            {discovered.map((d) => (
              <div
                key={d.baseUrl}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 p-2 dark:border-slate-700"
              >
                <span className="font-medium">
                  {presets.data!.find((p) => p.id === d.provider)?.name ?? d.provider}
                </span>
                <span className="text-xs text-slate-500">{d.baseUrl}</span>
                {d.models.slice(0, 6).map((m) => (
                  <Button
                    key={m}
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setAi({
                        ...ai,
                        provider: d.provider as ProviderId,
                        baseUrl: d.baseUrl,
                        model: m,
                        tier: 'small'
                      })
                    }
                  >
                    {m}
                  </Button>
                ))}
              </div>
            ))}
          </div>
        )}
        {test &&
          (test.ok ? (
            <Alert tone="green">
              <span className="inline-flex items-center gap-2">
                <CheckCircle2 className="size-4" aria-hidden />
                {t('model.testOk', { ms: test.ms })}
              </span>
            </Alert>
          ) : (
            <Alert tone="red">
              {test.code === 'unreachable'
                ? t('model.unreachable', { url: test.detail })
                : test.code === 'modelMissing'
                  ? t('model.modelMissing', { model: ai.model, list: test.detail })
                  : test.code
                    ? t(`search.modelOffline.${test.code}`, {
                        provider: preset.name,
                        time: test.detail ? new Date(test.detail).toLocaleString() : ''
                      })
                    : t('model.testFail', { error: test.error ?? test.reply })}
            </Alert>
          ))}
        {error && <Alert tone="red">{error}</Alert>}
      </div>
    </Card>
  )
}
