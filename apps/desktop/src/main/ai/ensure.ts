import type { AiSettings } from '@shared/types'
import { ensureClaude } from './claude-code'
import { ensureLocalServer } from './local-server'
import { getPreset } from './presets'

/** Checks that the configured model can answer; starts Ollama when it is not running. */
export async function ensureModel(settings: AiSettings): Promise<void> {
  if (getPreset(settings.provider).sdk === 'claude-code') return ensureClaude()
  return ensureLocalServer(settings)
}
