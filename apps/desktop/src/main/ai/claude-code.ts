import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, posix, win32 } from 'node:path'
import type { AiSettings, ClaudeUsage } from '@shared/types'
import { canonicalJobUrl } from '@shared/jobUrl'
import { Gate } from './gate'
import { ModelOfflineError } from './offline'
import type {
  CompleteOptions,
  LlmClient,
  ResearchOptions,
  ResearchResult,
  SeenPage
} from './client'

/**
 * Runs the user's own Claude Code program (`claude -p`) as a subprocess.
 *
 * The app never sees or stores Claude credentials: signing in happens inside the
 * `claude` program, once, by the user. Requests count against that account's plan
 * limits. See docs/claude-engine.md.
 */

export interface ClaudeProgram {
  cmd: string
  /** Arguments that come before ours (the script path for npm installs). */
  args: string[]
  env?: Record<string, string>
}

/** Runs a JavaScript entry point with the Node inside Electron (or plain Node in tests). */
const viaNode = (script: string): ClaudeProgram => ({
  cmd: process.execPath,
  args: [script],
  env: { ELECTRON_RUN_AS_NODE: '1' }
})

/**
 * Finds the installed `claude` program. Apps started from the Dock or the Start
 * menu get a short PATH, so the usual install folders are checked as well.
 * JF_CLAUDE_PATH overrides the search (tests, unusual installs).
 */
export function findClaude(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  exists: (p: string) => boolean = existsSync,
  home: string = homedir()
): ClaudeProgram | null {
  const forced = env.JF_CLAUDE_PATH
  if (forced) {
    if (!exists(forced)) return null
    return /\.[cm]?js$/.test(forced) ? viaNode(forced) : { cmd: forced, args: [] }
  }
  const path = env.PATH ?? env.Path ?? ''
  if (platform === 'win32') {
    const dirs = path.split(';').filter(Boolean)
    const exe = [
      win32.join(home, '.local', 'bin', 'claude.exe'),
      ...dirs.map((d) => win32.join(d, 'claude.exe')),
      ...(env.LOCALAPPDATA
        ? [win32.join(env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', 'claude.exe')]
        : [])
    ].find(exists)
    if (exe) return { cmd: exe, args: [] }
    // npm installs a .cmd shim, which can't be started without a shell. Use what it points to.
    const shims = [...(env.APPDATA ? [win32.join(env.APPDATA, 'npm')] : []), ...dirs]
    for (const dir of shims) {
      const pkg = win32.join(dir, 'node_modules', '@anthropic-ai', 'claude-code')
      const bin = win32.join(pkg, 'bin', 'claude.exe')
      if (exists(bin)) return { cmd: bin, args: [] }
      const cli = win32.join(pkg, 'cli.js')
      if (exists(cli)) return viaNode(cli)
    }
    return null
  }
  const found = [
    posix.join(home, '.local/bin/claude'),
    ...path
      .split(':')
      .filter(Boolean)
      .map((d) => posix.join(d, 'claude')),
    '/opt/homebrew/bin/claude',
    '/usr/local/bin/claude',
    posix.join(home, '.claude/local/claude'),
    posix.join(home, '.npm-global/bin/claude')
  ].find(exists)
  return found ? { cmd: found, args: [] } : null
}

/**
 * Environment for the subprocess. An API key left in the environment would take
 * priority over the plan and bill every request, so those variables are removed.
 */
export function claudeEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const out = { ...env }
  for (const k of [
    'ANTHROPIC_API_KEY',
    'ANTHROPIC_AUTH_TOKEN',
    'ANTHROPIC_BASE_URL',
    'CLAUDE_CODE_USE_BEDROCK',
    'CLAUDE_CODE_USE_VERTEX',
    'CLAUDE_CODE_USE_FOUNDRY'
  ])
    delete out[k]
  return out
}

interface StreamEvent {
  type?: string
  subtype?: string
  is_error?: boolean
  result?: string
  structured_output?: unknown
  errors?: string[]
  message?: { content?: unknown }
  tool_use_result?: unknown
  rate_limit_info?: {
    status?: string
    resetsAt?: number
    unifiedWindows?: Record<string, { utilization?: number; resetsAt?: number } | undefined>
  }
}

interface RunResult {
  events: StreamEvent[]
  stderr: string
  code: number | null
}

interface RunOptions {
  args: string[]
  stdin?: string
  cwd: string
  signal?: AbortSignal
  timeoutMs: number
  onEvent?: (e: StreamEvent) => void
}

/** Starts the program, feeds the prompt through stdin and reads one JSON event per line. */
export function runClaude(program: ClaudeProgram, opts: RunOptions): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    if (opts.signal?.aborted) return reject(new Error('Cancelled'))
    mkdirSync(opts.cwd, { recursive: true })
    const child = spawn(program.cmd, [...program.args, ...opts.args], {
      cwd: opts.cwd,
      env: { ...claudeEnv(), ...program.env },
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe']
    })
    const events: StreamEvent[] = []
    let stderr = ''
    let buffer = ''
    let failure: Error | null = null
    const stop = (why: string): void => {
      failure ??= new Error(why)
      child.kill()
    }
    const onAbort = (): void => stop('Cancelled')
    const timer = setTimeout(
      () => stop(`Claude took longer than ${Math.round(opts.timeoutMs / 60_000)} minutes`),
      opts.timeoutMs
    )
    opts.signal?.addEventListener('abort', onAbort, { once: true })
    const cleanUp = (): void => {
      clearTimeout(timer)
      opts.signal?.removeEventListener('abort', onAbort)
    }
    const line = (text: string): void => {
      if (!text.trim().startsWith('{')) return
      try {
        const e = JSON.parse(text) as StreamEvent
        events.push(e)
        opts.onEvent?.(e)
      } catch {
        // Not an event (a warning printed by the program).
      }
    }
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      buffer += chunk
      for (let i = buffer.indexOf('\n'); i >= 0; i = buffer.indexOf('\n')) {
        line(buffer.slice(0, i))
        buffer = buffer.slice(i + 1)
      }
    })
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => {
      stderr = (stderr + chunk).slice(-4000)
    })
    child.once('error', (err) => {
      cleanUp()
      reject(failure ?? err)
    })
    child.once('close', (code) => {
      cleanUp()
      if (buffer) line(buffer)
      if (failure) reject(failure)
      else resolve({ events, stderr, code })
    })
    child.stdin.on('error', () => {
      // The program ended before reading everything; the close handler reports why.
    })
    child.stdin.end(opts.stdin ?? '')
  })
}

const NAME = 'Claude'
const SIGNED_OUT = /not logged in|please run \/login|invalid api key|oauth token (has )?expired/i
const LIMIT = /(usage|session|weekly|5-hour|opus) limit|limit reached|hit your .{0,20}limit/i

/** Reads the plan usage the program reports after each request. */
export function readUsage(events: StreamEvent[]): ClaudeUsage | null {
  const info = events.filter((e) => e.type === 'rate_limit_event').at(-1)?.rate_limit_info
  if (!info) return null
  const pct = (v?: number): number | null => (v === undefined ? null : Math.round(v * 100))
  return {
    fiveHour: pct(info.unifiedWindows?.five_hour?.utilization),
    sevenDay: pct(info.unifiedWindows?.seven_day?.utilization),
    resetsAt: info.resetsAt ? new Date(info.resetsAt * 1000).toISOString() : null
  }
}

/** Turns a failed run into an error the app can explain, or returns null when it worked. */
export function claudeFailure(run: RunResult): Error | null {
  const result = run.events.filter((e) => e.type === 'result').at(-1)
  if (result && !result.is_error && result.subtype === 'success') return null
  const text =
    [result?.result, ...(result?.errors ?? []), run.stderr].filter(Boolean).join(' ').trim() ||
    `claude stopped with code ${run.code}`
  const limit = run.events.filter((e) => e.type === 'rate_limit_event').at(-1)?.rate_limit_info
  if (limit?.status === 'rejected' || LIMIT.test(text))
    return new ModelOfflineError(NAME, '', 'planLimit', readUsage(run.events)?.resetsAt ?? null)
  if (SIGNED_OUT.test(text)) return new ModelOfflineError(NAME, '', 'signedOut')
  if (/unknown option/i.test(text))
    return new Error('Claude Code is too old for this app. Run "claude update", then try again.')
  return new Error(`Claude: ${text.slice(0, 400)}`)
}

/** Every page address a web search or page read returned, keyed by its canonical form. */
export function seenPages(events: StreamEvent[]): Map<string, SeenPage> {
  const out = new Map<string, SeenPage>()
  const add = (url: unknown, title: unknown): void => {
    if (typeof url !== 'string' || !/^https?:\/\//.test(url)) return
    const key = canonicalJobUrl(url)
    if (!out.has(key)) out.set(key, { url, title: typeof title === 'string' ? title : '' })
  }
  const walk = (v: unknown, depth = 0): void => {
    if (!v || typeof v !== 'object' || depth > 8) return
    if (Array.isArray(v)) return v.forEach((x) => walk(x, depth + 1))
    const o = v as Record<string, unknown>
    // A page that answered with an error doesn't count as seen.
    if (typeof o.code !== 'number' || o.code < 400) add(o.url, o.title)
    for (const x of Object.values(o)) walk(x, depth + 1)
  }
  for (const e of events) {
    if (e.type !== 'user') continue
    walk(e.tool_use_result)
    const content = e.message?.content
    if (!Array.isArray(content)) continue
    for (const block of content as { type?: string; content?: unknown }[]) {
      if (block.type !== 'tool_result') continue
      const text =
        typeof block.content === 'string' ? block.content : JSON.stringify(block.content ?? '')
      for (const m of text.matchAll(/https?:\/\/[^\s"'<>\\)\]]+/g)) add(m[0], '')
    }
  }
  return out
}

/** What a tool call is doing, for the progress line ("stage développeur télétravail"). */
function toolLabel(e: StreamEvent): string | null {
  if (e.type !== 'assistant' || !Array.isArray(e.message?.content)) return null
  for (const b of e.message.content as {
    type?: string
    name?: string
    input?: Record<string, unknown>
  }[]) {
    if (b.type !== 'tool_use') continue
    if (b.name === 'WebSearch') return String(b.input?.query ?? '')
    if (b.name === 'WebFetch') return String(b.input?.url ?? '')
  }
  return null
}

export interface ClaudeDeps {
  program?: () => ClaudeProgram | null
  /** Empty folder the program runs in, so it never reads the user's own files. */
  workDir?: string
}

const defaultWorkDir = (): string => join(tmpdir(), 'job-finder-claude')

export function createClaudeClient(settings: AiSettings, deps: ClaudeDeps = {}): LlmClient {
  const gate = new Gate(3)
  const workDir = deps.workDir ?? defaultWorkDir()
  const locate = deps.program ?? (() => findClaude())
  let usage: ClaudeUsage | null = null

  const systemFile = (system: string): string => {
    // Long guides don't fit on a Windows command line, so the system prompt is a file.
    const dir = join(workDir, 'prompts')
    mkdirSync(dir, { recursive: true })
    const file = join(dir, `${createHash('sha1').update(system).digest('hex')}.md`)
    if (!existsSync(file)) writeFileSync(file, system)
    return file
  }

  const run = async (
    opts: Pick<CompleteOptions, 'system' | 'prompt' | 'signal' | 'effort' | 'jsonSchema'> & {
      tools: string[]
      timeoutMs: number
      onEvent?: (e: StreamEvent) => void
    }
  ): Promise<{ text: string; structured: unknown; events: StreamEvent[] }> => {
    const program = locate()
    if (!program) throw new ModelOfflineError(NAME, '', 'claudeMissing')
    const res = await runClaude(program, {
      args: [
        '-p',
        '--safe-mode',
        '--no-session-persistence',
        '--model',
        settings.model || 'opus',
        '--effort',
        opts.effort ?? 'medium',
        '--system-prompt-file',
        systemFile(opts.system),
        '--output-format',
        'stream-json',
        '--verbose',
        '--permission-mode',
        'dontAsk',
        ...opts.tools,
        ...(opts.jsonSchema ? ['--json-schema', JSON.stringify(opts.jsonSchema)] : [])
      ],
      stdin: opts.prompt,
      cwd: join(workDir, 'work'),
      signal: opts.signal,
      timeoutMs: opts.timeoutMs,
      onEvent: opts.onEvent
    })
    usage = readUsage(res.events) ?? usage
    const failure = claudeFailure(res)
    if (failure) throw failure
    const result = res.events.filter((e) => e.type === 'result').at(-1)
    return {
      text: result?.result ?? '',
      structured: result?.structured_output,
      events: res.events
    }
  }

  return {
    label: `Claude · ${settings.model || 'opus'}`,
    tier: 'large',
    batchSize: 10,
    concurrency: 3,
    usage: () => usage,
    complete: (opts) =>
      gate.run(async () => {
        const { text, structured } = await run({
          ...opts,
          tools: ['--tools', ''],
          timeoutMs: 6 * 60_000
        })
        return structured === undefined ? text : JSON.stringify(structured)
      }),
    research: (opts: ResearchOptions): Promise<ResearchResult> =>
      gate.run(async () => {
        const { text, structured, events } = await run({
          ...opts,
          tools: [
            '--tools',
            'WebSearch,WebFetch',
            '--allowedTools',
            'WebSearch',
            'WebFetch',
            '--disallowedTools',
            ...opts.neverOpen.flatMap((d) => [`WebFetch(domain:${d})`, `WebFetch(domain:*.${d})`])
          ],
          timeoutMs: 12 * 60_000,
          onEvent: (e) => {
            const label = toolLabel(e)
            if (label) opts.onProgress?.(label)
          }
        })
        return { text, structured, pages: seenPages(events) }
      })
  }
}

export interface ClaudeStatus {
  installed: boolean
  signedIn: boolean
  /** Plan name when the program reports one ("pro", "max"). */
  plan: string
}

/** Asks the program whether the user is signed in. Uses no plan quota. */
export async function claudeStatus(deps: ClaudeDeps = {}): Promise<ClaudeStatus> {
  const program = (deps.program ?? (() => findClaude()))()
  if (!program) return { installed: false, signedIn: false, plan: '' }
  const lines: string[] = []
  const out = await new Promise<string>((resolve, reject) => {
    const cwd = join(deps.workDir ?? defaultWorkDir(), 'work')
    mkdirSync(cwd, { recursive: true })
    const child = spawn(program.cmd, [...program.args, 'auth', 'status'], {
      cwd,
      env: { ...claudeEnv(), ...program.env },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 30_000
    })
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (c: string) => lines.push(c))
    child.once('error', reject)
    child.once('close', () => resolve(lines.join('')))
  })
  try {
    const s = JSON.parse(out) as { loggedIn?: boolean; subscriptionType?: string }
    return { installed: true, signedIn: !!s.loggedIn, plan: s.subscriptionType ?? '' }
  } catch {
    // Older versions have no "auth status"; the first real request will tell.
    return { installed: true, signedIn: true, plan: '' }
  }
}

/** Throws ModelOfflineError when Claude can't be used yet, with the reason to show. */
export async function ensureClaude(deps: ClaudeDeps = {}): Promise<void> {
  const s = await claudeStatus(deps)
  if (!s.installed) throw new ModelOfflineError(NAME, '', 'claudeMissing')
  if (!s.signedIn) throw new ModelOfflineError(NAME, '', 'signedOut')
}
