import { generateText, type LanguageModel } from 'ai'
import { createAnthropic } from '@ai-sdk/anthropic'
import { createDeepSeek } from '@ai-sdk/deepseek'
import { createGoogle } from '@ai-sdk/google'
import { createMistral } from '@ai-sdk/mistral'
import { createMoonshotAI } from '@ai-sdk/moonshotai'
import { createOpenAI } from '@ai-sdk/openai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { createXai } from '@ai-sdk/xai'
import type { AiSettings, ClaudeUsage } from '@shared/types'
import { createClaudeClient, type ClaudeDeps } from './claude-code'
import { Gate } from './gate'
import { getPreset } from './presets'
import { ensureLocalServer, isConnectionError } from './local-server'

export interface CompleteOptions {
  system: string
  prompt: string
  temperature?: number
  maxOutputTokens?: number
  signal?: AbortSignal
  /** JSON Schema the answer must match; engines without support rely on the prompt. */
  jsonSchema?: Record<string, unknown>
  /** How hard the model should think, where the engine supports it. */
  effort?: 'low' | 'medium' | 'high'
}

export interface SeenPage {
  url: string
  title: string
}

export interface ResearchOptions extends Pick<
  CompleteOptions,
  'system' | 'prompt' | 'signal' | 'jsonSchema' | 'effort'
> {
  /** Sites the model may find through search but must never open. */
  neverOpen: string[]
  /** Called with each search query or page address. */
  onProgress?: (what: string) => void
}

export interface ResearchResult {
  text: string
  structured: unknown
  /** Every page its searches returned, by canonical address; used to reject invented links. */
  pages: Map<string, SeenPage>
}

/** The only interface features use. Tests pass a fake implementation. */
export interface LlmClient {
  readonly label: string
  readonly tier: AiSettings['tier']
  /** Job ads the model can judge in one request (default 1). */
  readonly batchSize?: number
  /** Requests it can serve at the same time (default 1). */
  readonly concurrency?: number
  complete(opts: CompleteOptions): Promise<string>
  /** Web research with search tools; only the Claude engine has it. */
  research?(opts: ResearchOptions): Promise<ResearchResult>
  /** Plan usage after the last request, when the engine reports it. */
  usage?(): ClaudeUsage | null
}

/**
 * Cleans a server address. On Windows, Node resolves "localhost" to the IPv6
 * address ::1 first, while Ollama and LM Studio listen on 127.0.0.1 only, which
 * shows up as "Cannot connect to API". Local servers also need the /v1 path.
 */
export function normalizeBaseUrl(url: string, local: boolean): string {
  let u = url.trim().replace(/\/+$/, '')
  if (!u) return u
  if (!/^https?:\/\//i.test(u)) u = `http://${u}`
  u = u.replace(/^(https?:\/\/)(localhost|\[::1\]|0\.0\.0\.0)(?=[:/]|$)/i, '$1127.0.0.1')
  if (local && !/\/v\d+(\/|$)/.test(new URL(u).pathname)) u = `${u}/v1`
  return u
}

export function resolveBaseUrl(settings: AiSettings): string {
  const preset = getPreset(settings.provider)
  return normalizeBaseUrl(settings.baseUrl || preset.defaultBaseUrl, preset.kind === 'local')
}

export function getModel(settings: AiSettings, apiKey: string | null): LanguageModel {
  const preset = getPreset(settings.provider)
  const baseURL = resolveBaseUrl(settings) || undefined
  const key = apiKey ?? undefined
  switch (preset.sdk) {
    case 'openai':
      return createOpenAI({ apiKey: key, baseURL })(settings.model)
    case 'anthropic':
      return createAnthropic({ apiKey: key, baseURL })(settings.model)
    case 'google':
      return createGoogle({ apiKey: key, baseURL })(settings.model)
    case 'moonshotai':
      return createMoonshotAI({ apiKey: key, baseURL })(settings.model)
    case 'deepseek':
      return createDeepSeek({ apiKey: key, baseURL })(settings.model)
    case 'mistral':
      return createMistral({ apiKey: key, baseURL })(settings.model)
    case 'xai':
      return createXai({ apiKey: key, baseURL })(settings.model)
    case 'openai-compatible':
      if (!baseURL) throw new Error('This provider needs a base URL')
      return createOpenAICompatible({ name: preset.id, baseURL, apiKey: key })(settings.model)
    case 'claude-code':
      throw new Error('Claude runs through its own program, not through an API')
  }
}

export function createLlmClient(
  settings: AiSettings,
  apiKey: string | null,
  claude: ClaudeDeps = {}
): LlmClient {
  if (getPreset(settings.provider).sdk === 'claude-code')
    return createClaudeClient(settings, claude)
  const model = getModel(settings, apiKey)
  const preset = getPreset(settings.provider)
  const gate = new Gate(preset.kind === 'local' ? 1 : 4)
  return {
    label: `${preset.name} · ${settings.model}`,
    tier: settings.tier,
    complete: (opts) =>
      gate.run(async () => {
        try {
          return await call(opts)
        } catch (err) {
          // A local server that is not running: start it (Ollama) and try once more,
          // or raise ModelOfflineError so callers can show a clear message.
          if (preset.kind !== 'local' || !isConnectionError(err) || opts.signal?.aborted) throw err
          await ensureLocalServer(settings)
          return call(opts)
        }
      })
  }

  async function call(opts: CompleteOptions): Promise<string> {
    const { text } = await generateText({
      model,
      system: opts.system,
      prompt: opts.prompt,
      temperature: opts.temperature ?? settings.temperature,
      maxOutputTokens: opts.maxOutputTokens ?? 2000,
      abortSignal: opts.signal,
      maxRetries: 1,
      // Thinking models (Gemma 4, Qwen) spend the whole token budget on hidden
      // reasoning and return empty text; Ollama turns it off with "none".
      providerOptions:
        settings.provider === 'ollama' ? { ollama: { reasoningEffort: 'none' } } : undefined
    })
    return text
  }
}
