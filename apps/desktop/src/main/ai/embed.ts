import { cosineSimilarity, embedMany, type EmbeddingModel } from 'ai'
import { createGoogle } from '@ai-sdk/google'
import { createMistral } from '@ai-sdk/mistral'
import { createOpenAI } from '@ai-sdk/openai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import type { AiSettings } from '@shared/types'
import { resolveBaseUrl } from './client'
import { getPreset } from './presets'

/** Turns texts into vectors; used to pre-score jobs before the main model grades them. */
export interface Embedder {
  readonly label: string
  embed(texts: string[], signal?: AbortSignal): Promise<number[][]>
}

/** Embedding model on the same provider as the chat model, or null if it has none. */
export function createEmbedder(
  settings: AiSettings,
  apiKey: string | null,
  model: string
): Embedder | null {
  if (!model.trim()) return null
  const preset = getPreset(settings.provider)
  const baseURL = resolveBaseUrl(settings) || undefined
  const key = apiKey ?? undefined
  let m: EmbeddingModel
  switch (preset.sdk) {
    case 'openai-compatible':
      if (!baseURL) return null
      m = createOpenAICompatible({ name: preset.id, baseURL, apiKey: key }).embeddingModel(model)
      break
    case 'openai':
      m = createOpenAI({ apiKey: key, baseURL }).embeddingModel(model)
      break
    case 'google':
      m = createGoogle({ apiKey: key, baseURL }).embeddingModel(model)
      break
    case 'mistral':
      m = createMistral({ apiKey: key, baseURL }).embeddingModel(model)
      break
    default:
      return null
  }
  return {
    label: `${preset.name} · ${model}`,
    async embed(texts, signal) {
      const out: number[][] = []
      // Small batches keep local servers responsive and let a cancel stop early.
      for (let i = 0; i < texts.length; i += 32) {
        const { embeddings } = await embedMany({
          model: m,
          values: texts.slice(i, i + 32),
          abortSignal: signal,
          maxRetries: 1
        })
        out.push(...embeddings)
      }
      return out
    }
  }
}

/**
 * Similarity threshold for a strictness of 0 to 100. Calibrated on 232 live
 * remote jobs against the two fixture CVs (workflow "Pre-rank calibration",
 * Dec 2026). With embeddinggemma, 50 gives 0.30: it keeps about 95% of jobs
 * with a related title and skips about half of the rest. qwen3-embedding
 * scores about 0.02 higher, so the same setting is a little looser there.
 */
export function thresholdFor(strictness: number): number {
  const s = Math.min(100, Math.max(0, strictness)) / 100
  return 0.22 + s * 0.16
}

export { cosineSimilarity }
