import type { ProviderId } from '@shared/types'

export type SdkKind =
  | 'openai'
  | 'anthropic'
  | 'google'
  | 'moonshotai'
  | 'deepseek'
  | 'mistral'
  | 'xai'
  | 'openai-compatible'
  | 'claude-code'

export interface ProviderPreset {
  id: ProviderId
  name: string
  /** subscription = the user's own Claude Code sign-in; no key and no server address. */
  kind: 'subscription' | 'local' | 'hosted'
  sdk: SdkKind
  defaultBaseUrl: string
  needsKey: boolean
  suggestedModels: string[]
  keyUrl?: string
}

/**
 * Adding an OpenAI-compatible provider is one new row here, no new code.
 * Model names are suggestions only; the user can type any model id.
 */
export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'claude',
    name: 'Claude (your subscription)',
    kind: 'subscription',
    sdk: 'claude-code',
    defaultBaseUrl: '',
    needsKey: false,
    suggestedModels: ['opus', 'sonnet', 'haiku']
  },
  {
    id: 'ollama',
    name: 'Ollama',
    kind: 'local',
    sdk: 'openai-compatible',
    defaultBaseUrl: 'http://127.0.0.1:11434/v1',
    needsKey: false,
    suggestedModels: ['gemma4:26b', 'gemma4:12b', 'gemma4:e4b']
  },
  {
    id: 'lmstudio',
    name: 'LM Studio',
    kind: 'local',
    sdk: 'openai-compatible',
    defaultBaseUrl: 'http://127.0.0.1:1234/v1',
    needsKey: false,
    suggestedModels: ['google/gemma-4-26b-a4b']
  },
  {
    id: 'llamacpp',
    name: 'llama.cpp server',
    kind: 'local',
    sdk: 'openai-compatible',
    defaultBaseUrl: 'http://127.0.0.1:8080/v1',
    needsKey: false,
    suggestedModels: ['default']
  },
  {
    id: 'openai',
    name: 'OpenAI (ChatGPT)',
    kind: 'hosted',
    sdk: 'openai',
    defaultBaseUrl: 'https://api.openai.com/v1',
    needsKey: true,
    suggestedModels: ['gpt-5-mini', 'gpt-5'],
    keyUrl: 'https://platform.openai.com/api-keys'
  },
  {
    id: 'anthropic',
    name: 'Anthropic API (Claude)',
    kind: 'hosted',
    sdk: 'anthropic',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    needsKey: true,
    suggestedModels: ['claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-opus-5-5'],
    keyUrl: 'https://console.anthropic.com/settings/keys'
  },
  {
    id: 'google',
    name: 'Google Gemini',
    kind: 'hosted',
    sdk: 'google',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    needsKey: true,
    suggestedModels: ['gemini-3-flash', 'gemini-3-pro'],
    keyUrl: 'https://aistudio.google.com/apikey'
  },
  {
    id: 'moonshot',
    name: 'Moonshot (Kimi)',
    kind: 'hosted',
    sdk: 'moonshotai',
    defaultBaseUrl: 'https://api.moonshot.ai/v1',
    needsKey: true,
    suggestedModels: ['kimi-k2']
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    kind: 'hosted',
    sdk: 'deepseek',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    needsKey: true,
    suggestedModels: ['deepseek-chat']
  },
  {
    id: 'mistral',
    name: 'Mistral',
    kind: 'hosted',
    sdk: 'mistral',
    defaultBaseUrl: 'https://api.mistral.ai/v1',
    needsKey: true,
    suggestedModels: ['mistral-medium-latest', 'mistral-small-latest']
  },
  {
    id: 'xai',
    name: 'xAI (Grok)',
    kind: 'hosted',
    sdk: 'xai',
    defaultBaseUrl: 'https://api.x.ai/v1',
    needsKey: true,
    suggestedModels: ['grok-4']
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    kind: 'hosted',
    sdk: 'openai-compatible',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    needsKey: true,
    suggestedModels: ['google/gemma-4-26b-a4b-it']
  },
  {
    id: 'custom',
    name: 'Other (OpenAI-compatible)',
    kind: 'hosted',
    sdk: 'openai-compatible',
    defaultBaseUrl: '',
    needsKey: false,
    suggestedModels: []
  }
]

export function getPreset(id: ProviderId): ProviderPreset {
  const p = PROVIDER_PRESETS.find((x) => x.id === id)
  if (!p) throw new Error(`Unknown provider ${id}`)
  return p
}
