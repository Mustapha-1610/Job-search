import { generateText, type LanguageModel } from 'ai'
import { createAnthropic } from '@ai-sdk/anthropic'
import { createDeepSeek } from '@ai-sdk/deepseek'
import { createGoogle } from '@ai-sdk/google'
import { createMistral } from '@ai-sdk/mistral'
import { createMoonshotAI } from '@ai-sdk/moonshotai'
import { createOpenAI } from '@ai-sdk/openai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { createXai } from '@ai-sdk/xai'
import type { AiSettings } from '@shared/types'
import { getPreset } from './presets'

export interface CompleteOptions {
  system: string
  prompt: string
  temperature?: number
  maxOutputTokens?: number
  signal?: AbortSignal
}

/** The only interface features use. Tests pass a fake implementation. */
export interface LlmClient {
  readonly label: string
  readonly tier: AiSettings['tier']
  complete(opts: CompleteOptions): Promise<string>
}

export function getModel(settings: AiSettings, apiKey: string | null): LanguageModel {
  const preset = getPreset(settings.provider)
  const baseURL = settings.baseUrl || preset.defaultBaseUrl || undefined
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
  }
}

/** Simple concurrency gate: local models run one request at a time. */
class Gate {
  private active = 0
  private queue: (() => void)[] = []
  constructor(private readonly limit: number) {}
  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.limit) await new Promise<void>((r) => this.queue.push(r))
    this.active++
    try {
      return await fn()
    } finally {
      this.active--
      this.queue.shift()?.()
    }
  }
}

export function createLlmClient(settings: AiSettings, apiKey: string | null): LlmClient {
  const model = getModel(settings, apiKey)
  const preset = getPreset(settings.provider)
  const gate = new Gate(preset.kind === 'local' ? 1 : 4)
  return {
    label: `${preset.name} · ${settings.model}`,
    tier: settings.tier,
    complete: (opts) =>
      gate.run(async () => {
        const { text } = await generateText({
          model,
          system: opts.system,
          prompt: opts.prompt,
          temperature: opts.temperature ?? settings.temperature,
          maxOutputTokens: opts.maxOutputTokens ?? 2000,
          abortSignal: opts.signal,
          maxRetries: 1
        })
        return text
      })
  }
}
