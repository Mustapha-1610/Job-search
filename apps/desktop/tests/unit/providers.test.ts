import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createLlmClient } from '../../src/main/ai/client'
import { smokeTest } from '../../src/main/ai/tasks'
import type { AiSettings, ProviderId } from '../../src/shared/types'

// Phase 2 acceptance: the same smoke task returns valid JSON with Ollama,
// LM Studio, OpenAI, Anthropic, Gemini and a custom OpenAI-compatible URL.
// One fake server speaks each provider's wire format, so the real AI SDK
// providers run end to end without the network.

const REPLY = '{"ok": true, "word": "ready"}'
const seen: { path: string; auth: string }[] = []

function respond(path: string): unknown {
  if (path.endsWith('/chat/completions'))
    return {
      id: 'c1',
      object: 'chat.completion',
      created: 1,
      model: 'm',
      choices: [
        { index: 0, message: { role: 'assistant', content: REPLY }, finish_reason: 'stop' }
      ],
      usage: { prompt_tokens: 5, completion_tokens: 5, total_tokens: 10 }
    }
  if (path.endsWith('/responses'))
    return {
      id: 'r1',
      object: 'response',
      created_at: 1,
      model: 'm',
      status: 'completed',
      output: [
        {
          type: 'message',
          id: 'msg1',
          role: 'assistant',
          status: 'completed',
          content: [{ type: 'output_text', text: REPLY, annotations: [] }]
        }
      ],
      usage: { input_tokens: 5, output_tokens: 5, total_tokens: 10 }
    }
  if (path.endsWith('/messages'))
    return {
      id: 'a1',
      type: 'message',
      role: 'assistant',
      model: 'm',
      content: [{ type: 'text', text: REPLY }],
      stop_reason: 'end_turn',
      stop_sequence: null,
      usage: { input_tokens: 5, output_tokens: 5 }
    }
  if (path.includes(':generateContent'))
    return {
      candidates: [{ content: { role: 'model', parts: [{ text: REPLY }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 5, totalTokenCount: 10 }
    }
  return null
}

let server: Server
let base = ''

beforeAll(async () => {
  server = createServer((req, res) => {
    const path = (req.url ?? '').split('?')[0] ?? ''
    seen.push({
      path,
      auth: String(
        req.headers.authorization ?? req.headers['x-api-key'] ?? req.headers['x-goog-api-key'] ?? ''
      )
    })
    req.resume()
    req.on('end', () => {
      const body = respond(path)
      res.writeHead(body ? 200 : 404, { 'content-type': 'application/json' })
      res.end(JSON.stringify(body ?? { error: { message: `no route ${path}` } }))
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(() => new Promise<void>((r) => server.close(() => r())))

const cases: { provider: ProviderId; path: string; key: string | null; expectPath: RegExp }[] = [
  { provider: 'ollama', path: '/v1', key: null, expectPath: /\/v1\/chat\/completions$/ },
  { provider: 'lmstudio', path: '', key: null, expectPath: /\/v1\/chat\/completions$/ },
  { provider: 'openai', path: '/v1', key: 'sk-test', expectPath: /\/v1\/responses$/ },
  { provider: 'anthropic', path: '/v1', key: 'sk-ant-test', expectPath: /\/v1\/messages$/ },
  { provider: 'google', path: '/v1beta', key: 'g-test', expectPath: /:generateContent$/ },
  {
    provider: 'custom',
    path: '/my/api/v1',
    key: 'custom-key',
    expectPath: /\/my\/api\/v1\/chat\/completions$/
  }
]

describe('provider smoke test', () => {
  for (const c of cases) {
    it(`${c.provider} returns valid JSON`, async () => {
      const settings: AiSettings = {
        provider: c.provider,
        model: 'test-model',
        baseUrl: `${base}${c.path}`,
        tier: 'small',
        temperature: 0
      }
      const before = seen.length
      const out = await smokeTest(createLlmClient(settings, c.key))
      expect(out).toMatchObject({ ok: true, reply: 'ready' })
      const hit = seen.slice(before)
      expect(hit.length).toBe(1)
      expect(hit[0]?.path).toMatch(c.expectPath)
      if (c.key) expect(hit[0]?.auth).toContain(c.key)
    })
  }
})
