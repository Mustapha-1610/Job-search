import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { win32 } from 'node:path'
import type { AiSettings } from '@shared/types'
import { resolveBaseUrl } from './client'
import { probeModels } from './discovery'
import { getPreset } from './presets'

/** Why a local model server could not be reached. */
export type OfflineReason = 'notInstalled' | 'noAnswer' | 'notStartable'

/** Raised when the configured local model server is not running and could not be started. */
export class ModelOfflineError extends Error {
  constructor(
    readonly provider: string,
    readonly baseUrl: string,
    readonly reason: OfflineReason
  ) {
    super(`${provider} is not running at ${baseUrl}`)
    this.name = 'ModelOfflineError'
  }
}

/** True for "server not listening" style failures (not for model or prompt errors). */
export function isConnectionError(err: unknown): boolean {
  for (let e: unknown = err, i = 0; e && i < 5; i++) {
    const msg =
      e instanceof Error ? `${e.message} ${(e as { code?: string }).code ?? ''}` : String(e)
    if (
      /ECONNREFUSED|ECONNRESET|EHOSTUNREACH|Cannot connect to API|fetch failed|socket hang up/i.test(
        msg
      )
    )
      return true
    e =
      (e as { cause?: unknown; lastError?: unknown }).lastError ?? (e as { cause?: unknown }).cause
  }
  return false
}

/** Ways to start Ollama on this OS, most preferred first. */
export function ollamaLaunchers(
  platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  exists: (p: string) => boolean = existsSync
): { cmd: string; args: string[] }[] {
  const out: { cmd: string; args: string[] }[] = []
  if (platform === 'win32') {
    const dir = win32.join(env.LOCALAPPDATA ?? '', 'Programs', 'Ollama')
    // The tray app starts the server the same way as at login.
    if (exists(win32.join(dir, 'ollama app.exe')))
      out.push({ cmd: win32.join(dir, 'ollama app.exe'), args: [] })
    if (exists(win32.join(dir, 'ollama.exe')))
      out.push({ cmd: win32.join(dir, 'ollama.exe'), args: ['serve'] })
  } else if (platform === 'darwin') {
    if (exists('/Applications/Ollama.app')) out.push({ cmd: 'open', args: ['-a', 'Ollama'] })
    for (const p of ['/opt/homebrew/bin/ollama', '/usr/local/bin/ollama'])
      if (exists(p)) out.push({ cmd: p, args: ['serve'] })
  } else {
    for (const p of ['/usr/local/bin/ollama', '/usr/bin/ollama'])
      if (exists(p)) out.push({ cmd: p, args: ['serve'] })
  }
  return out
}

function launch(cmd: string, args: string[]): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true })
      child.once('error', () => resolve(false))
      child.once('spawn', () => {
        child.unref()
        resolve(true)
      })
    } catch {
      resolve(false)
    }
  })
}

export interface EnsureDeps {
  probe?: (baseUrl: string) => Promise<string[] | null>
  launchers?: () => { cmd: string; args: string[] }[]
  launch?: (cmd: string, args: string[]) => Promise<boolean>
  waitMs?: number
  stepMs?: number
}

let pending: Promise<void> | null = null

/**
 * Makes sure the configured local model server answers. Hosted providers pass
 * straight through. If Ollama is installed but not running, starts it and waits
 * up to 60 s (the first start loads the model list). Throws ModelOfflineError
 * when the server still does not answer.
 */
export async function ensureLocalServer(
  settings: AiSettings,
  deps: EnsureDeps = {}
): Promise<void> {
  const preset = getPreset(settings.provider)
  if (preset.kind !== 'local') return
  const baseUrl = resolveBaseUrl(settings)
  const probe = deps.probe ?? probeModels
  if (await probe(baseUrl)) return
  if (settings.provider !== 'ollama' || !/\/\/127\.0\.0\.1[:/]/.test(baseUrl))
    throw new ModelOfflineError(preset.name, baseUrl, 'notStartable')
  // One start attempt at a time, shared by every caller.
  pending ??= (async () => {
    const launchers = (deps.launchers ?? ollamaLaunchers)()
    if (launchers.length === 0) throw new ModelOfflineError(preset.name, baseUrl, 'notInstalled')
    let started = false
    for (const l of launchers) if ((started = await (deps.launch ?? launch)(l.cmd, l.args))) break
    if (!started) throw new ModelOfflineError(preset.name, baseUrl, 'notInstalled')
    const until = Date.now() + (deps.waitMs ?? 60_000)
    while (Date.now() < until) {
      await new Promise((r) => setTimeout(r, deps.stepMs ?? 1000))
      if (await probe(baseUrl)) return
    }
    throw new ModelOfflineError(preset.name, baseUrl, 'noAnswer')
  })().finally(() => {
    pending = null
  })
  await pending
}
