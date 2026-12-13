import { describe, expect, it } from 'vitest'
import type { AiSettings } from '@shared/types'
import {
  ensureLocalServer,
  isConnectionError,
  ModelOfflineError,
  ollamaLaunchers
} from '../../src/main/ai/local-server'
import { remoteOnly, toWorkMode } from '../../src/main/connectors/util'

const ollama: AiSettings = {
  provider: 'ollama',
  model: 'gemma4:26b',
  baseUrl: '',
  tier: 'small',
  temperature: 0.2
}

describe('local model server', () => {
  it('recognises "server not running" errors only', () => {
    const sdk = Object.assign(new Error('Failed after 2 attempts.'), {
      lastError: new Error('Cannot connect to API: connect ECONNREFUSED 127.0.0.1:11434')
    })
    expect(isConnectionError(sdk)).toBe(true)
    expect(isConnectionError(new TypeError('fetch failed'))).toBe(true)
    expect(isConnectionError(new Error('No JSON found in the answer'))).toBe(false)
  })

  it('finds the Ollama app on Windows and macOS', () => {
    const win = ollamaLaunchers(
      'win32',
      { LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' },
      () => true
    )
    expect(win[0]!.cmd).toMatch(/ollama app\.exe$/)
    expect(win[1]!.args).toEqual(['serve'])
    expect(ollamaLaunchers('darwin', {}, (p) => p === '/Applications/Ollama.app')).toEqual([
      { cmd: 'open', args: ['-a', 'Ollama'] }
    ])
    expect(ollamaLaunchers('linux', {}, () => false)).toEqual([])
  })

  it('does nothing when the server answers', async () => {
    let launched = 0
    await ensureLocalServer(ollama, {
      probe: async () => ['gemma4:26b'],
      launch: async () => (launched++, true)
    })
    expect(launched).toBe(0)
  })

  it('starts Ollama and waits until it answers', async () => {
    let up = false
    let probes = 0
    await ensureLocalServer(ollama, {
      probe: async () => (++probes > 2 && up ? ['gemma4:26b'] : null),
      launchers: () => [{ cmd: 'ollama', args: ['serve'] }],
      launch: async () => ((up = true), true),
      stepMs: 1
    })
    expect(up).toBe(true)
  })

  it('reports when Ollama is not installed or never answers', async () => {
    const down = { probe: async () => null, stepMs: 1, waitMs: 20 }
    await expect(ensureLocalServer(ollama, { ...down, launchers: () => [] })).rejects.toMatchObject(
      { reason: 'notInstalled' }
    )
    await expect(
      ensureLocalServer(ollama, {
        ...down,
        launchers: () => [{ cmd: 'ollama', args: ['serve'] }],
        launch: async () => true
      })
    ).rejects.toBeInstanceOf(ModelOfflineError)
  })

  it('never tries to start LM Studio or hosted providers', async () => {
    await expect(
      ensureLocalServer({ ...ollama, provider: 'lmstudio' }, { probe: async () => null })
    ).rejects.toMatchObject({ reason: 'notStartable' })
    await ensureLocalServer({ ...ollama, provider: 'openai' }, { probe: async () => null })
  })
})

describe('work mode from text', () => {
  it('reads remote, hybrid and on-site in several languages', () => {
    expect(toWorkMode('Télétravail complet')).toBe('remote')
    expect(toWorkMode('Milano (smart working)')).toBe('remote')
    expect(toWorkMode('Madrid, teletrabajo')).toBe('remote')
    expect(toWorkMode('Home Office möglich')).toBe('remote')
    expect(toWorkMode('Hybrid - 2 days remote')).toBe('hybrid')
    expect(toWorkMode('Lavoro ibrido')).toBe('hybrid')
    expect(toWorkMode('On-site, Paris')).toBe('onsite')
    expect(toWorkMode('Paris')).toBe('unknown')
    expect(toWorkMode(null, true)).toBe('remote')
  })
  it('knows when a search wants remote jobs only', () => {
    expect(remoteOnly({ workModes: ['remote'] })).toBe(true)
    expect(remoteOnly({ workModes: ['remote', 'hybrid'] })).toBe(false)
    expect(remoteOnly({ workModes: [] })).toBe(false)
  })
})
