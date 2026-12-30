import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import type { AiSettings } from '@shared/types'
import {
  claudeEnv,
  claudeFailure,
  createClaudeClient,
  ensureClaude,
  findClaude,
  seenPages
} from '../../src/main/ai/claude-code'
import { completeJson } from '../../src/main/ai/json'
import { ModelOfflineError } from '../../src/main/ai/offline'

const settings: AiSettings = {
  provider: 'claude',
  model: 'opus',
  baseUrl: '',
  tier: 'large',
  temperature: 0.3
}

/** A stand-in for the `claude` program: records its arguments and stdin, prints the given events. */
function fakeClaude(events: unknown[], authStatus: unknown = { loggedIn: true }) {
  const dir = mkdtempSync(join(tmpdir(), 'jf-claude-'))
  const script = join(dir, 'claude.cjs')
  const log = join(dir, 'log.json')
  writeFileSync(
    script,
    `const fs = require('fs')
     const args = process.argv.slice(2)
     if (args[0] === 'auth') { console.log(${JSON.stringify(JSON.stringify(authStatus))}); process.exit(0) }
     const stdin = fs.readFileSync(0, 'utf8')
     const file = args[args.indexOf('--system-prompt-file') + 1]
     fs.writeFileSync(${JSON.stringify(log)}, JSON.stringify({
       args, stdin, system: fs.readFileSync(file, 'utf8'), key: process.env.ANTHROPIC_API_KEY ?? null
     }))
     for (const e of ${JSON.stringify(events)}) console.log(JSON.stringify(e))`
  )
  const deps = {
    workDir: join(dir, 'work'),
    program: () => ({ cmd: process.execPath, args: [script] })
  }
  return {
    deps,
    log: () =>
      JSON.parse(readFileSync(log, 'utf8')) as {
        args: string[]
        stdin: string
        system: string
        key: string | null
      }
  }
}

const ok = (over: object = {}): object => ({
  type: 'result',
  subtype: 'success',
  is_error: false,
  result: 'hello',
  ...over
})

describe('finding the claude program', () => {
  it('looks in the usual folders when PATH is short', () => {
    const has = (p: string) => (x: string) => x === p
    expect(
      findClaude('darwin', { PATH: '/usr/bin' }, has('/Users/me/.local/bin/claude'), '/Users/me')
    ).toEqual({ cmd: '/Users/me/.local/bin/claude', args: [] })
    expect(
      findClaude('win32', { Path: '' }, has('C:\\U\\me\\.local\\bin\\claude.exe'), 'C:\\U\\me')
    ).toEqual({ cmd: 'C:\\U\\me\\.local\\bin\\claude.exe', args: [] })
  })

  it('uses the script behind the npm shim on Windows, never the .cmd file', () => {
    const cli = 'C:\\R\\npm\\node_modules\\@anthropic-ai\\claude-code\\cli.js'
    const found = findClaude('win32', { APPDATA: 'C:\\R', Path: '' }, (p) => p === cli, 'C:\\U')
    expect(found?.args).toEqual([cli])
    expect(found?.cmd).toBe(process.execPath)
  })

  it('returns null when it is not installed', () => {
    expect(findClaude('linux', { PATH: '/usr/bin' }, () => false, '/home/me')).toBeNull()
  })
})

describe('running claude', () => {
  it('never passes an API key, so the plan is used', () => {
    const env = claudeEnv({ ANTHROPIC_API_KEY: 'sk', ANTHROPIC_AUTH_TOKEN: 't', PATH: '/bin' })
    expect(env).toEqual({ PATH: '/bin' })
  })

  it('sends the prompt through stdin and returns the structured answer', async () => {
    const fake = fakeClaude([ok({ structured_output: { score: 80 } })])
    const client = createClaudeClient(settings, fake.deps)
    const out = await completeJson(client, z.object({ score: z.number().min(0).max(100) }), {
      system: 'Judge "this" job',
      prompt: 'line one\nline "two"',
      shape: '{"score": 0}'
    })
    expect(out).toEqual({ score: 80 })
    const { args, stdin, system } = fake.log()
    expect(stdin).toBe('line one\nline "two"')
    expect(system).toContain('Judge "this" job')
    expect(args).toContain('--safe-mode')
    expect(args[args.indexOf('--model') + 1]).toBe('opus')
    expect(args[args.indexOf('--tools') + 1]).toBe('')
    const schema = JSON.parse(args[args.indexOf('--json-schema') + 1]!) as Record<string, unknown>
    expect(schema.type).toBe('object')
    expect(schema.$schema).toBeUndefined()
  })

  it('reports plan usage and only allows search tools for research', async () => {
    const fake = fakeClaude([
      {
        type: 'assistant',
        message: {
          content: [{ type: 'tool_use', name: 'WebSearch', input: { query: 'stage développeur' } }]
        }
      },
      {
        type: 'user',
        message: { content: [] },
        tool_use_result: {
          results: [
            {
              content: [
                {
                  title: 'Stage dev',
                  url: 'https://fr.linkedin.com/jobs/view/stage-dev-chez-acme-4012345678?trk=x'
                }
              ]
            }
          ]
        }
      },
      {
        type: 'rate_limit_event',
        rate_limit_info: {
          status: 'allowed',
          resetsAt: 1798675800,
          unifiedWindows: { five_hour: { utilization: 0.63 }, seven_day: { utilization: 0.28 } }
        }
      },
      ok({ structured_output: { jobs: [] } })
    ])
    const client = createClaudeClient(settings, fake.deps)
    const seen: string[] = []
    const res = await client.research!({
      system: 's',
      prompt: 'p',
      neverOpen: ['linkedin.com'],
      onProgress: (q) => seen.push(q)
    })
    expect(seen).toEqual(['stage développeur'])
    expect([...res.pages.keys()]).toEqual(['https://www.linkedin.com/jobs/view/4012345678'])
    expect(client.usage!()).toMatchObject({ fiveHour: 63, sevenDay: 28 })
    const { args } = fake.log()
    expect(args[args.indexOf('--tools') + 1]).toBe('WebSearch,WebFetch')
    expect(args).toContain('WebFetch(domain:linkedin.com)')
    expect(args).toContain('WebFetch(domain:*.linkedin.com)')
    expect(args).not.toContain('--dangerously-skip-permissions')
  })

  it('explains a missing program, a missing sign-in and a reached limit', async () => {
    await expect(ensureClaude({ program: () => null })).rejects.toMatchObject({
      reason: 'claudeMissing'
    })
    await expect(ensureClaude(fakeClaude([], { loggedIn: false }).deps)).rejects.toMatchObject({
      reason: 'signedOut'
    })
    await expect(ensureClaude(fakeClaude([]).deps)).resolves.toBeUndefined()
    const limited = claudeFailure({
      stderr: '',
      code: 1,
      events: [
        { type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: 1798675800 } },
        { type: 'result', subtype: 'success', is_error: true, result: "You've hit your limit" }
      ]
    })
    expect(limited).toBeInstanceOf(ModelOfflineError)
    expect(limited).toMatchObject({ reason: 'planLimit', resetsAt: '2026-12-31T00:10:00.000Z' })
    const signedOut = claudeFailure({
      stderr: '',
      code: 1,
      events: [
        {
          type: 'result',
          subtype: 'success',
          is_error: true,
          result: 'Not logged in · Please run /login'
        }
      ]
    })
    expect(signedOut).toMatchObject({ reason: 'signedOut' })
  })

  it('stops the program when the search is cancelled', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'jf-claude-'))
    const script = join(dir, 'slow.cjs')
    writeFileSync(script, 'setTimeout(() => {}, 60000)')
    const client = createClaudeClient(settings, {
      workDir: dir,
      program: () => ({ cmd: process.execPath, args: [script] })
    })
    const c = new AbortController()
    setTimeout(() => c.abort(), 100)
    await expect(client.complete({ system: 's', prompt: 'p', signal: c.signal })).rejects.toThrow(
      'Cancelled'
    )
  })
})

describe('pages returned by searches', () => {
  it('collects links from result text as well as structured results', () => {
    const pages = seenPages([
      {
        type: 'user',
        message: {
          content: [
            {
              type: 'tool_result',
              content:
                'Links: [{"title":"Stage","url":"https://fr.indeed.com/q-stage-emplois.html?from=x"}]'
            }
          ]
        }
      }
    ])
    expect([...pages.keys()]).toEqual(['https://fr.indeed.com/q-stage-emplois.html'])
  })
})
