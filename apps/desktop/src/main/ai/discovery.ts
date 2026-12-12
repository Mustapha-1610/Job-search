import os from 'node:os'
import { normalizeBaseUrl } from './client'
import { PROVIDER_PRESETS } from './presets'

export interface LocalServer {
  provider: 'ollama' | 'lmstudio' | 'llamacpp'
  baseUrl: string
  models: string[]
}

async function listModels(baseUrl: string, timeoutMs = 1500): Promise<string[] | null> {
  try {
    const res = await fetch(`${baseUrl}/models`, { signal: AbortSignal.timeout(timeoutMs) })
    if (!res.ok) return null
    const body = (await res.json()) as { data?: { id: string }[] }
    return (body.data ?? []).map((m) => m.id)
  } catch {
    return null
  }
}

/** Probes the default ports of Ollama, LM Studio and llama.cpp. */
export async function discoverLocalServers(): Promise<LocalServer[]> {
  const locals = PROVIDER_PRESETS.filter((p) => p.kind === 'local')
  const found = await Promise.all(
    locals.map(async (p) => {
      const models = await listModels(p.defaultBaseUrl)
      return models
        ? { provider: p.id as LocalServer['provider'], baseUrl: p.defaultBaseUrl, models }
        : null
    })
  )
  return found.filter((x): x is LocalServer => x !== null)
}

export async function listModelsAt(baseUrl: string): Promise<string[]> {
  return (await listModels(normalizeBaseUrl(baseUrl, true), 4000)) ?? []
}

/** Null when the server does not answer at all. */
export async function probeModels(baseUrl: string): Promise<string[] | null> {
  return listModels(baseUrl, 4000)
}

export interface HardwareHint {
  ramGb: number
  cpu: string
  recommendation: 'gemma4_26b' | 'gemma4_12b' | 'gemma4_e4b' | 'any'
}

/**
 * RAM-based hint (GPU memory is not readable reliably without native code).
 * It is only a hint; the user can pick any model.
 */
export function hardwareHint(): HardwareHint {
  const ramGb = Math.round(os.totalmem() / 1024 ** 3)
  const cpu = os.cpus()[0]?.model ?? ''
  const recommendation =
    ramGb >= 64 ? 'any' : ramGb >= 30 ? 'gemma4_26b' : ramGb >= 15 ? 'gemma4_12b' : 'gemma4_e4b'
  return { ramGb, cpu, recommendation }
}
