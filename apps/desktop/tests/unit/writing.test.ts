import { describe, expect, it } from 'vitest'
import { autoFix, lintText } from '../../src/main/writing/humanizer'
import { checkFacts, checkLetterFacts, novelWords } from '../../src/main/writing/factGuard'

describe('humanizer linter', () => {
  it('flags stock AI words, contrasts, dashes and exclamation marks', () => {
    const flags = lintText(
      'I am passionate about this pivotal role — it is not just a job but a calling! Additionally, I delve deep.',
      'en'
    )
    const rules = new Set(flags.map((f) => f.rule))
    expect(rules).toEqual(new Set(['ai-word', 'contrast', 'dash', 'exclamation']))
  })

  it('uses French and Italian word lists', () => {
    expect(
      lintText('En outre, je suis passionné par ce poste.', 'fr').map((f) => f.match)
    ).toContain('en outre')
    expect(lintText('Inoltre, ho esperienza in Zendesk.', 'it').map((f) => f.match)).toContain(
      'inoltre'
    )
  })

  it('passes plain, specific text', () => {
    const text =
      'I handled about 150 tickets a day in Zendesk. Customers wrote in English and French. The fraud team promoted me after a year.'
    expect(lintText(text, 'en')).toEqual([])
  })

  it('auto-fixes dashes, curly quotes, bold and exclamation marks', () => {
    expect(autoFix('Great team — **really** “good”!')).toBe('Great team, really "good".')
  })
})

describe('fact guard', () => {
  const cv =
    'Cut API response times by 40% across 15 endpoints with PostgreSQL. Built a chat with Supabase and Next.js. Zendesk, 150 tickets a day.'

  it('accepts text that only uses CV facts', () => {
    expect(
      checkFacts('I cut response times by 40% on 15 endpoints using Postgres and NextJS.', [cv])
    ).toEqual([])
  })

  it('rejects invented numbers and tools', () => {
    const v = checkFacts('I cut response times by 60% with Kubernetes and handled 150 tickets.', [
      cv
    ])
    expect(v).toContainEqual({ kind: 'number', value: '60%' })
    expect(v).toContainEqual({ kind: 'term', value: 'kubernetes' })
    expect(v.find((x) => x.value === '150')).toBeUndefined()
  })

  it('flags AI claims only when the CV has none, and not French or Italian "ai"', () => {
    expect(checkFacts('Shipped features using AI-assisted development.', [cv])).toContainEqual({
      kind: 'term',
      value: 'AI'
    })
    expect(checkFacts("J'ai réduit le temps de réponse de 40%.", [cv])).toEqual([])
    expect(checkFacts('Ho risposto ai clienti con Zendesk.', [cv])).toEqual([])
    expect(checkFacts('Built an AI chatbot.', [`${cv} Chatbot built with Gemini.`])).toEqual([])
  })

  it("lets a letter name the company's tools but not claim them", () => {
    const ad = 'Our team uses Java and Kafka every day.'
    expect(
      checkLetterFacts('I am drawn to this role because your team uses Java.', [cv], ad)
    ).toEqual([])
    expect(checkLetterFacts('Votre équipe utilise Java au quotidien.', [cv], ad)).toEqual([])
    expect(checkLetterFacts('I built three services in Java.', [cv], ad)).toContainEqual({
      kind: 'term',
      value: 'java'
    })
    // Not in the ad either: always a violation.
    expect(checkLetterFacts('Your team uses Kubernetes.', [cv], ad)).toContainEqual({
      kind: 'term',
      value: 'kubernetes'
    })
  })

  it('finds soft claims a CV rewrite adds', () => {
    const base =
      'Optimized PostgreSQL queries, cutting API response times by 40% across 15 endpoints.'
    expect(
      novelWords(
        'Optimized PostgreSQL queries and cut API response times by 40% on 15 endpoints.',
        [base]
      )
    ).toEqual([])
    expect(
      novelWords(
        'Mentored junior engineers on observability while optimizing PostgreSQL queries.',
        [base]
      ).length
    ).toBeGreaterThan(2)
  })
})

describe('feed dates', () => {
  it('parses feed date formats and never throws', async () => {
    const { isoDate } = await import('../../src/main/connectors/util')
    expect(isoDate('2026-05-01 10:00:00 UTC')).toBe('2026-05-01T10:00:00.000Z')
    expect(isoDate(1767225600)).toBe('2026-01-01T00:00:00.000Z')
    expect(isoDate('not a date')).toBeNull()
    expect(isoDate(null)).toBeNull()
  })
})

describe('model server address', () => {
  it('fixes localhost and the missing /v1 path', async () => {
    const { normalizeBaseUrl } = await import('../../src/main/ai/client')
    expect(normalizeBaseUrl('http://localhost:11434', true)).toBe('http://127.0.0.1:11434/v1')
    expect(normalizeBaseUrl('localhost:1234/v1/', true)).toBe('http://127.0.0.1:1234/v1')
    expect(normalizeBaseUrl('https://openrouter.ai/api/v1', false)).toBe(
      'https://openrouter.ai/api/v1'
    )
  })

  it('turns off hidden thinking for Ollama', async () => {
    const { createServer } = await import('node:http')
    const { createLlmClient } = await import('../../src/main/ai/client')
    let body: Record<string, unknown> = {}
    const server = createServer((req, res) => {
      let raw = ''
      req.on('data', (c) => (raw += c))
      req.on('end', () => {
        body = JSON.parse(raw)
        res.setHeader('Content-Type', 'application/json')
        res.end(
          JSON.stringify({
            id: '1',
            object: 'chat.completion',
            created: 0,
            model: 'm',
            choices: [
              { index: 0, message: { role: 'assistant', content: '{}' }, finish_reason: 'stop' }
            ]
          })
        )
      })
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const port = (server.address() as { port: number }).port
    const llm = createLlmClient(
      {
        provider: 'ollama',
        model: 'm',
        baseUrl: `http://127.0.0.1:${port}/v1`,
        tier: 'small',
        temperature: 0
      },
      null
    )
    await llm.complete({ system: 's', prompt: 'p' })
    server.close()
    expect(body.reasoning_effort).toBe('none')
  })
})
