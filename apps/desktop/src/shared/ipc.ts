import { z } from 'zod'
import type {
  AppSettings,
  Application,
  ApplicationStatus,
  ApplicationWithJob,
  Cv,
  CvReview,
  JobTarget,
  JobWithScore,
  PlatformCheckResult,
  Profile,
  SearchFilters,
  SearchStatus,
  SourceInfo,
  UpdateStatus
} from './types'

/**
 * Single source of truth for every IPC channel between the renderer (UI) and
 * the main process. Each channel has a Zod schema for its request (checked in
 * the main process, because the renderer is treated as untrusted) and a
 * TypeScript response type.
 */
const channel =
  <Res>() =>
  <S extends z.ZodType>(schema: S) => ({ schema, res: undefined as unknown as Res })

const id = z.number().int().positive()
const anyObject = z.record(z.string(), z.unknown())
const filters = z.object({
  targetIds: z.array(id),
  countries: z.array(z.string().max(8)).max(10),
  workModes: z.array(z.enum(['remote', 'hybrid', 'onsite'])),
  employmentTypes: z.array(z.enum(['full_time', 'part_time', 'internship', 'contract'])),
  postedWithin: z.enum(['1d', '3d', '7d', '14d', '30d', 'any']),
  includeKeywords: z.array(z.string().max(80)),
  excludeKeywords: z.array(z.string().max(80)),
  languages: z.array(z.string().max(5)).max(10).optional(),
  maxExperience: z.number().int().min(0).max(30).nullable().optional()
})

export interface ProviderPresetInfo {
  id: string
  name: string
  kind: 'subscription' | 'local' | 'hosted'
  defaultBaseUrl: string
  needsKey: boolean
  suggestedModels: string[]
  keyUrl?: string
}

export const contract = {
  'app:ping': channel<{ reply: string; receivedAt: string }>()(
    z.object({ message: z.string().max(200) })
  ),
  'app:info': channel<{ name: string; version: string; platform: string; dataDir: string }>()(
    z.undefined()
  ),
  'app:openExternal': channel<boolean>()(z.string().url()),
  'app:openPath': channel<boolean>()(z.string().min(1)),
  'update:status': channel<UpdateStatus>()(z.undefined()),
  'update:check': channel<UpdateStatus>()(z.undefined()),
  'update:install': channel<boolean>()(z.undefined()),
  'app:titleBar': channel<boolean>()(
    z.object({ symbolColor: z.string().regex(/^#[0-9a-f]{6}$/i) })
  ),
  'db:health': channel<{ ok: boolean; tables: string[]; appliedMigrations: number }>()(
    z.undefined()
  ),

  'settings:get': channel<AppSettings>()(z.undefined()),
  'settings:save': channel<AppSettings>()(anyObject),
  'profile:get': channel<Profile>()(z.undefined()),
  'profile:save': channel<Profile>()(anyObject),

  'ai:presets': channel<ProviderPresetInfo[]>()(z.undefined()),
  'ai:discover': channel<{ provider: string; baseUrl: string; models: string[] }[]>()(
    z.undefined()
  ),
  'ai:hardware': channel<{ ramGb: number; cpu: string; recommendation: string }>()(z.undefined()),
  'ai:models': channel<string[]>()(z.string().max(300)),
  /** Whether Claude Code is installed and signed in on this computer. */
  'ai:claudeStatus': channel<{ installed: boolean; signedIn: boolean; plan: string }>()(
    z.undefined()
  ),
  'ai:hasKey': channel<boolean>()(z.string().max(40)),
  /** Asks the local Ollama server to download a model (used for the pre-rank embedding model). */
  'ai:pullModel': channel<boolean>()(z.string().min(1).max(120)),
  /** Embeds a short text with the pre-rank model to check it works; returns ms. */
  'ai:testEmbed': channel<{ ms: number; dims: number }>()(z.string().min(1).max(120)),
  'ai:saveConfig': channel<AppSettings>()(
    z.object({
      ai: z.object({
        provider: z.string(),
        model: z.string().min(1).max(200),
        baseUrl: z.string().max(300),
        tier: z.enum(['small', 'large']),
        temperature: z.number().min(0).max(2)
      }),
      apiKey: z.string().max(400).nullable()
    })
  ),
  'ai:test': channel<{
    ok: boolean
    ms: number
    reply: string
    error?: string
    code?: 'unreachable' | 'modelMissing' | 'claudeMissing' | 'signedOut' | 'planLimit'
    detail?: string
  }>()(z.undefined()),

  'cv:list': channel<Cv[]>()(z.undefined()),
  'cv:importFile': channel<Cv | null>()(z.object({ label: z.string().max(80) })),
  'cv:importText': channel<Cv>()(
    z.object({ label: z.string().max(80), text: z.string().min(20).max(300_000) })
  ),
  'cv:update': channel<Cv>()(
    z.object({
      id,
      label: z.string().max(80).optional(),
      language: z.string().max(5).optional(),
      source: z.string().max(300_000).optional()
    })
  ),
  'cv:delete': channel<{ blockedBy: string[] }>()(id),
  'cv:review': channel<CvReview>()(id),
  'cv:applyFix': channel<Cv>()(
    z.object({ cvId: id, target: z.string(), text: z.string().max(1000) })
  ),
  'cv:dismissFix': channel<Cv>()(z.object({ cvId: id, itemId: z.string() })),
  'cv:preview': channel<{ path: string; engine: 'latex' | 'html'; error?: string }>()(id),

  'targets:list': channel<JobTarget[]>()(z.undefined()),
  'targets:save': channel<JobTarget>()(
    z.object({
      id: id.optional(),
      label: z.string().min(1).max(80),
      keywords: z.array(z.string().max(80)),
      excludeKeywords: z.array(z.string().max(80)),
      cvId: id.nullable()
    })
  ),
  'targets:delete': channel<boolean>()(id),

  'sources:list': channel<SourceInfo[]>()(z.undefined()),
  'sources:toggle': channel<boolean>()(z.object({ id: z.string().max(120), enabled: z.boolean() })),
  'sources:toggleMany': channel<boolean>()(
    z.object({ ids: z.array(z.string().max(120)).max(500), enabled: z.boolean() })
  ),
  'sources:remove': channel<boolean>()(z.string().max(120)),
  'platform:check': channel<PlatformCheckResult>()(z.string().min(3).max(500)),
  'platform:add': channel<boolean>()(anyObject),

  'search:start': channel<{ runId: number }>()(filters),
  'search:status': channel<SearchStatus>()(z.undefined()),
  'search:cancel': channel<boolean>()(z.undefined()),
  'search:pauseRanking': channel<boolean>()(z.boolean()),
  'search:retryModel': channel<boolean>()(z.undefined()),
  'search:results': channel<{
    runId: number | null
    jobs: JobWithScore[]
    /** Filters of that search, to show how each job stands against them. */
    filters: SearchFilters | null
  }>()(id.nullable()),
  'search:lastFilters': channel<SearchFilters | null>()(z.undefined()),

  'jobs:save': channel<boolean>()(z.object({ jobId: id, saved: z.boolean() })),
  'jobs:saved': channel<JobWithScore[]>()(z.undefined()),
  'jobs:addByUrl': channel<{ jobId: number | null; manualOnly: boolean }>()(
    z.object({
      url: z.string().url(),
      title: z.string().max(200),
      company: z.string().max(200),
      description: z.string().max(50_000)
    })
  ),
  /** Scores hand-added jobs against every target now (model if connected, else keywords). */
  /** Reads the jobs in a results page or alert email the user copied; ranks them in the background. */
  'jobs:importPasted': channel<{ found: number; added: number; truncated: boolean }>()(
    z.object({ text: z.string().max(1_000_000), html: z.string().max(12_000_000) })
  ),
  /** The user applied on the site themselves (or takes that back). */
  'jobs:markApplied': channel<boolean>()(z.object({ jobId: id, applied: z.boolean() })),
  'jobs:rankNow': channel<{ grade: string; score: number; target: string } | null>()(
    z.number().int().positive()
  ),

  'apply:start': channel<{ queued: number[]; skipped: { jobId: number; reason: string }[] }>()(
    z.object({ jobIds: z.array(id).min(1).max(200), allowDuplicate: z.boolean() })
  ),
  'apply:list': channel<ApplicationWithJob[]>()(z.undefined()),
  'apply:get': channel<ApplicationWithJob | null>()(id),
  'apply:saveEdits': channel<Application>()(
    z.object({
      id,
      coverLetter: z.string().max(20_000).optional(),
      formAnswers: z.array(z.object({ question: z.string(), answer: z.string() })).optional()
    })
  ),
  'apply:approve': channel<boolean>()(id),
  'apply:skip': channel<boolean>()(id),
  'apply:regenerate': channel<boolean>()(id),
  'apply:markDone': channel<Application>()(id),
  'apply:setStatus': channel<Application>()(
    z.object({
      id,
      status: z.enum([
        'submitted',
        'manual_done',
        'interview',
        'offer',
        'rejected'
      ]) as z.ZodType<ApplicationStatus>,
      notes: z.string().max(5000).optional()
    })
  ),
  'apply:exportCsv': channel<string | null>()(z.undefined())
} as const

export type IpcChannel = keyof typeof contract
export type IpcRequest<C extends IpcChannel> = z.infer<(typeof contract)[C]['schema']>
export type IpcResponse<C extends IpcChannel> = (typeof contract)[C]['res']

export type IpcResult<C extends IpcChannel> =
  { ok: true; data: IpcResponse<C> } | { ok: false; error: string }

export const ipcRequestSchemas = Object.fromEntries(
  Object.entries(contract).map(([k, v]) => [k, v.schema])
) as {
  [C in IpcChannel]: (typeof contract)[C]['schema']
}

export const IPC_CHANNELS = Object.keys(contract) as IpcChannel[]

export function isIpcChannel(value: unknown): value is IpcChannel {
  return typeof value === 'string' && value in contract
}

/** Shape of the API that the preload script exposes on `window.api`. */
export interface RendererApi {
  invoke<C extends IpcChannel>(
    channel: C,
    ...args: IpcRequest<C> extends undefined ? [] : [IpcRequest<C>]
  ): Promise<IpcResult<C>>
}
