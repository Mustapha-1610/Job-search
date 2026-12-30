import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { AppSettings, Cv, CvReview, Profile, SearchFilters, UpdateStatus } from '@shared/types'
import type { IpcHandlers } from './router'
import type { AppDatabase } from '../db/client'
import { databaseHealth } from '../db/client'
import type { Repo } from '../db/repo'
import { createEmbedder } from '../ai/embed'
import { PROVIDER_PRESETS } from '../ai/presets'
import { claudeStatus } from '../ai/claude-code'
import { ModelOfflineError } from '../ai/offline'
import { discoverLocalServers, hardwareHint, listModelsAt, probeModels } from '../ai/discovery'
import { resolveBaseUrl, type LlmClient } from '../ai/client'
import { getPreset } from '../ai/presets'
import { parseCvText, reviewCv, smokeTest } from '../ai/tasks'
import { importCv } from '../cv/import'
import { applyLatexEdits, parseLatexCv } from '../cv/latex'
import { compileLatex } from '../cv/tectonic'
import { cvToHtml } from '../cv/render'
import type { SearchService } from '../search/service'
import type { ApplyService } from '../apply/service'
import { RANK_PROMPT_VERSION } from '../prompts'
import { checkPlatform } from '../platform/check'
import { toSourceInfo } from '../connectors/registry'
import { applyModeFor, detectAts } from '../connectors/ats'
import type { SourceConnector } from '../connectors/types'
import { applyContentEdits } from '../writing/pipeline'
import { applicationsCsv } from './csv'

export interface HandlerContext {
  appName: string
  appVersion: string
  dataDir: string
  toolsDir: string
  db: AppDatabase
  repo: Repo
  search: SearchService
  apply: ApplyService
  connectors: () => SourceConnector[]
  llm: () => LlmClient | null
  secrets: { get(name: string): string | null; set(name: string, value: string | null): void }
  openFileDialog: () => Promise<{ path: string; buffer: Buffer } | null>
  saveFileDialog: (defaultName: string) => Promise<string | null>
  openExternal: (url: string) => void
  openPath: (path: string) => Promise<void>
  /** Colour of the native window buttons drawn over the app's title bar (Windows/Linux). */
  setTitleBarColors?: (symbolColor: string) => void
  updater?: { getStatus(): UpdateStatus; check(): Promise<UpdateStatus>; install(): void }
  htmlToPdf: (html: string) => Promise<Buffer>
  fetchText: (url: string) => Promise<string>
}

export function createHandlers(ctx: HandlerContext): IpcHandlers {
  const { repo } = ctx
  const requireLlm = (): LlmClient => {
    const llm = ctx.llm()
    if (!llm) throw new Error('noModel')
    return llm
  }

  const createCv = async (label: string, buffer: Buffer, fileName: string): Promise<Cv> => {
    const imported = await importCv(buffer, fileName)
    let content = imported.content
    if (imported.format !== 'latex') {
      const llm = ctx.llm()
      if (llm) content = await parseCvText(llm, imported.source).catch(() => imported.content)
    }
    return repo.createCv({
      label: label || fileName,
      language: 'en',
      format: imported.format,
      source: imported.source,
      content
    })
  }

  return {
    'app:ping': ({ message }) => ({
      reply: `pong: ${message}`,
      receivedAt: new Date().toISOString()
    }),
    'app:info': () => ({
      name: ctx.appName,
      version: ctx.appVersion,
      platform: process.platform,
      dataDir: ctx.dataDir
    }),
    'app:openExternal': (url) => {
      if (!/^https?:\/\//.test(url)) return false
      ctx.openExternal(url)
      return true
    },
    'app:openPath': async (path) => {
      if (!path.startsWith(ctx.dataDir)) return false
      await ctx.openPath(path)
      return true
    },
    'update:status': () =>
      ctx.updater?.getStatus() ?? { state: 'devBuild', version: ctx.appVersion },
    'update:check': async () =>
      (await ctx.updater?.check()) ?? { state: 'devBuild', version: ctx.appVersion },
    'update:install': () => {
      ctx.updater?.install()
      return true
    },
    'app:titleBar': ({ symbolColor }) => {
      ctx.setTitleBarColors?.(symbolColor)
      return true
    },
    'db:health': () => databaseHealth(ctx.db),

    'settings:get': () => repo.getSettings(),
    'settings:save': (patch) => {
      const allowed: (keyof AppSettings)[] = [
        'uiLanguage',
        'theme',
        'reviewBeforeSend',
        'letterTone',
        'letterLength',
        'onboardingDone',
        'autoUpdate',
        'crashReports',
        'tourDone',
        'preRankModel',
        'preRankStrictness',
        'claudeSearchDepth',
        'applyInApp'
      ]
      const clean = Object.fromEntries(
        Object.entries(patch).filter(([k]) => allowed.includes(k as keyof AppSettings))
      )
      return repo.saveSettings(clean as Partial<AppSettings>)
    },
    'profile:get': () => repo.getProfile(),
    'profile:save': (p) => repo.saveProfile({ ...repo.getProfile(), ...(p as Partial<Profile>) }),

    'ai:presets': () =>
      PROVIDER_PRESETS.map(
        ({ id, name, kind, defaultBaseUrl, needsKey, suggestedModels, keyUrl }) => ({
          id,
          name,
          kind,
          defaultBaseUrl,
          needsKey,
          suggestedModels,
          keyUrl
        })
      ),
    'ai:discover': () => discoverLocalServers(),
    'ai:hardware': () => hardwareHint(),
    'ai:models': (baseUrl) => listModelsAt(baseUrl),
    'ai:claudeStatus': () => claudeStatus(),
    'ai:hasKey': (provider) => !!ctx.secrets.get(`apikey:${provider}`),
    'ai:pullModel': async (model) => {
      const ai = repo.getSettings().ai
      if (!ai || ai.provider !== 'ollama')
        throw new Error('Downloading models works with Ollama only')
      const root = resolveBaseUrl(ai).replace(/\/v1\/?$/, '')
      const res = await fetch(`${root}/api/pull`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model, stream: false }),
        signal: AbortSignal.timeout(30 * 60_000)
      })
      if (!res.ok)
        throw new Error(`Ollama answered ${res.status}: ${(await res.text()).slice(0, 200)}`)
      return true
    },
    'ai:testEmbed': async (model) => {
      const ai = repo.getSettings().ai
      if (!ai) throw new Error('Connect a model first')
      const embedder = createEmbedder(ai, ctx.secrets.get(`apikey:${ai.provider}`), model)
      if (!embedder) throw new Error('This provider has no embedding models in the app yet')
      const start = Date.now()
      const [v] = await embedder.embed(['Software engineer, React and TypeScript'])
      return { ms: Date.now() - start, dims: v?.length ?? 0 }
    },
    'ai:saveConfig': ({ ai, apiKey }) => {
      if (!PROVIDER_PRESETS.some((p) => p.id === ai.provider)) throw new Error('Unknown provider')
      if (apiKey !== null) ctx.secrets.set(`apikey:${ai.provider}`, apiKey || null)
      return repo.saveSettings({ ai: ai as AppSettings['ai'] })
    },
    'ai:test': async () => {
      const ai = repo.getSettings().ai
      if (ai && getPreset(ai.provider).sdk === 'openai-compatible') {
        // Check the server and the model first, so the error says what to fix.
        const url = resolveBaseUrl(ai)
        const models = await probeModels(url)
        if (models === null)
          return { ok: false, ms: 0, reply: '', code: 'unreachable', detail: url }
        const base = (m: string): string => m.replace(/:latest$/, '').toLowerCase()
        if (models.length > 0 && !models.some((m) => base(m) === base(ai.model))) {
          return {
            ok: false,
            ms: 0,
            reply: '',
            code: 'modelMissing',
            detail: models.slice(0, 12).join(', ')
          }
        }
      }
      try {
        return await smokeTest(requireLlm())
      } catch (err) {
        if (
          err instanceof ModelOfflineError &&
          (err.reason === 'claudeMissing' ||
            err.reason === 'signedOut' ||
            err.reason === 'planLimit')
        )
          return {
            ok: false,
            ms: 0,
            reply: '',
            code: err.reason,
            ...(err.resetsAt ? { detail: err.resetsAt } : {})
          }
        return {
          ok: false,
          ms: 0,
          reply: '',
          error: err instanceof Error ? err.message : String(err)
        }
      }
    },

    'cv:list': () => repo.listCvs(),
    'cv:importFile': async ({ label }) => {
      const file = await ctx.openFileDialog()
      if (!file) return null
      return createCv(label, file.buffer, file.path)
    },
    'cv:importText': ({ label, text }) => {
      const isLatex = /\\documentclass|\\begin\{document\}/.test(text)
      return createCv(label, Buffer.from(text, 'utf8'), isLatex ? 'cv.tex' : 'cv.txt')
    },
    'cv:update': ({ id, ...patch }) => {
      const cv = repo.getCv(id)
      if (!cv) throw new Error('CV not found')
      const content =
        patch.source !== undefined && cv.format === 'latex'
          ? parseLatexCv(patch.source).content
          : undefined
      return repo.updateCv(id, { ...patch, ...(content ? { content } : {}) })
    },
    'cv:delete': (id) => ({ blockedBy: repo.deleteCv(id) }),
    'cv:review': async (id) => {
      const cv = repo.getCv(id)
      if (!cv) throw new Error('CV not found')
      const review = await reviewCv(
        requireLlm(),
        cv.content,
        repo.getSettings().uiLanguage,
        repo
          .listTargets()
          .filter((t) => t.cvId === id)
          .map((t) => t.label)
      )
      repo.updateCv(id, { review })
      return review
    },
    'cv:applyFix': ({ cvId, target, text }) => {
      const cv = repo.getCv(cvId)
      if (!cv) throw new Error('CV not found')
      const edits = [{ op: 'rewrite' as const, id: target, text }]
      const review: CvReview | null = cv.review
        ? { ...cv.review, items: cv.review.items.filter((i) => i.target !== target) }
        : null
      if (cv.format === 'latex') {
        const source = applyLatexEdits(cv.source, edits)
        return repo.updateCv(cvId, { source, content: parseLatexCv(source).content, review })
      }
      return repo.updateCv(cvId, { content: applyContentEdits(cv.content, edits), review })
    },
    'cv:dismissFix': ({ cvId, itemId }) => {
      const cv = repo.getCv(cvId)
      if (!cv?.review) throw new Error('CV not found')
      return repo.updateCv(cvId, {
        review: { ...cv.review, items: cv.review.items.filter((i) => i.id !== itemId) }
      })
    },
    'cv:preview': async (id) => {
      const cv = repo.getCv(id)
      if (!cv) throw new Error('CV not found')
      const dir = join(ctx.dataDir, 'cv-previews', String(id))
      if (cv.format === 'latex') {
        try {
          const out = await compileLatex(ctx.toolsDir, dir, 'cv', cv.source)
          return { path: out.pdfPath, engine: 'latex' as const }
        } catch (err) {
          const path = join(ctx.dataDir, 'cv-previews', `cv-${id}.pdf`)
          writeFileSync(path, await ctx.htmlToPdf(cvToHtml(cv.content)))
          return {
            path,
            engine: 'html' as const,
            error: err instanceof Error ? err.message : String(err)
          }
        }
      }
      const path = join(ctx.dataDir, 'cv-previews', `cv-${id}.pdf`)
      writeFileSync(path, await ctx.htmlToPdf(cvToHtml(cv.content)))
      return { path, engine: 'html' as const }
    },

    'targets:list': () => repo.listTargets(),
    'targets:save': (t) => repo.saveTarget(t),
    'targets:delete': (id) => {
      repo.deleteTarget(id)
      return true
    },

    'sources:list': () => {
      const states = repo.sourceStates()
      const stats = repo.lastRunStats() as {
        sources?: { sourceId: string; state: string; found: number; message: string }[]
      } | null
      const last = new Map((stats?.sources ?? []).map((p) => [p.sourceId, p]))
      return ctx.connectors().map((c) => {
        const p = last.get(c.id)
        return {
          ...toSourceInfo(c, states.get(c.id)?.enabled !== false),
          kind: c.id.startsWith('user:') ? ('user' as const) : c.kind,
          ...(p ? { last: { state: p.state, found: p.found, message: p.message } } : {})
        }
      })
    },
    'sources:toggle': ({ id, enabled }) => {
      const state = repo.sourceStates().get(id)
      repo.setSource(id, enabled, state?.config, state?.addedByUser ?? false)
      return true
    },
    'sources:toggleMany': ({ ids, enabled }) => {
      const states = repo.sourceStates()
      for (const id of ids) {
        const state = states.get(id)
        repo.setSource(id, enabled, state?.config, state?.addedByUser ?? false)
      }
      return true
    },
    'sources:remove': (id) => {
      repo.removeSource(id)
      return true
    },
    'platform:check': (url) => checkPlatform(url, ctx.fetchText),
    'platform:add': (raw) => {
      const r = raw as {
        canAdd?: boolean
        url?: string
        name?: string
        reasonKey?: string
        detail?: string
      }
      if (!r.canAdd || !r.url) return false
      if (
        r.reasonKey === 'platform.reason.embeddedAts' ||
        r.reasonKey?.startsWith('platform.reason.ats')
      ) {
        const [ats, slug] =
          r.reasonKey === 'platform.reason.embeddedAts'
            ? r.detail!.split(':')
            : [r.detail!, r.name!]
        repo.setSource(
          `learned:${ats}:${slug}`,
          true,
          { company: slug, ats, slug, countries: ['REMOTE'], sectors: [] },
          true
        )
        return true
      }
      const kind = r.reasonKey === 'platform.reason.rss' ? 'rss' : 'jsonld'
      const url = kind === 'rss' ? r.detail! : r.url
      repo.setSource(
        `user:${new URL(r.url).hostname}`,
        true,
        { kind, url, name: r.name ?? new URL(r.url).hostname },
        true
      )
      return true
    },

    'search:start': (filters) => ({ runId: ctx.search.start(filters as SearchFilters) }),
    'search:status': () => ctx.search.getStatus(),
    'search:cancel': () => {
      ctx.search.cancel()
      return true
    },
    'search:retryModel': () => ctx.search.retryModel(),
    'search:pauseRanking': (paused) => {
      ctx.search.setRankingPaused(paused)
      return true
    },
    'search:results': (runId) => {
      const id = runId ?? ctx.search.getStatus().runId ?? repo.lastRunId()
      return {
        runId: id,
        jobs: id ? repo.resultsForRun(id, RANK_PROMPT_VERSION) : [],
        filters: id ? repo.runFilters(id) : null
      }
    },
    'search:lastFilters': () => repo.lastRunFilters() as SearchFilters | null,

    'jobs:save': ({ jobId, saved }) => {
      repo.setSaved(jobId, saved)
      return true
    },
    'jobs:saved': () => repo.savedJobs(RANK_PROMPT_VERSION),
    'jobs:addByUrl': ({ url, title, company, description }) => {
      // A pasted link to a known company ATS (Greenhouse, Lever...) can be filled for the user.
      const atsType = detectAts(url)
      const applyMode = applyModeFor(atsType)
      const id = repo.addManualJob({ url, title, company, description, atsType, applyMode })
      return { jobId: id, manualOnly: applyMode === 'manual' }
    },

    'jobs:importPasted': async ({ text, html }) => {
      const res = await ctx.search.importPasted(html, text)
      return res
    },

    'jobs:markApplied': ({ jobId, applied }) => {
      repo.markApplied(jobId, applied)
      return applied
    },

    'jobs:rankNow': async (jobId) => {
      await ctx.search.rankNow([jobId])
      const best = repo.scoresForJob(jobId).sort((a, b) => b.score - a.score)[0]
      return best ? { grade: best.grade, score: best.score, target: best.targetLabel } : null
    },

    'apply:start': ({ jobIds, allowDuplicate }) => ctx.apply.start(jobIds, allowDuplicate),
    'apply:list': () => repo.listApplications(),
    'apply:get': (id) => repo.listApplications().find((a) => a.id === id) ?? null,
    'apply:saveEdits': ({ id, ...patch }) => ctx.apply.saveEdits(id, patch),
    'apply:approve': (id) => {
      ctx.apply.approve(id)
      return true
    },
    'apply:skip': (id) => {
      ctx.apply.skip(id)
      return true
    },
    'apply:regenerate': (id) => {
      ctx.apply.regenerate(id)
      return true
    },
    'apply:markDone': (id) => ctx.apply.markDone(id),
    'apply:setStatus': ({ id, status, notes }) =>
      repo.updateApplication(id, {
        status,
        ...(notes !== undefined ? { notes } : {}),
        ...(status === 'submitted' || status === 'manual_done'
          ? { submittedAt: new Date().toISOString() }
          : {})
      }),
    'apply:exportCsv': async () => {
      const path = await ctx.saveFileDialog('applications.csv')
      if (!path) return null
      writeFileSync(path, applicationsCsv(repo.listApplications()))
      return path
    }
  }
}
