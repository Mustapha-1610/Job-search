import { z } from 'zod'
import type { CompleteOptions, LlmClient } from './client'

/** Pulls the first JSON object or array out of model text (handles ```json fences and think tags). */
export function extractJson(text: string): unknown {
  const cleaned = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
  const fence = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const body = fence ? fence[1]!.trim() : cleaned
  const start = body.search(/[[{]/)
  if (start < 0) throw new Error('No JSON found in the model answer')
  const open = body[start]
  const close = open === '{' ? '}' : ']'
  let depth = 0
  let inString = false
  let escaped = false
  for (let i = start; i < body.length; i++) {
    const ch = body[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') inString = true
    else if (ch === open) depth++
    else if (ch === close) {
      depth--
      if (depth === 0) return JSON.parse(body.slice(start, i + 1))
    }
  }
  throw new Error('The JSON in the model answer is incomplete')
}

/** JSON Schema for providers that enforce one (without the dialect line, which some reject). */
export function jsonSchemaOf(schema: z.ZodType): Record<string, unknown> {
  const out = z.toJSONSchema(schema, { unrepresentable: 'any' }) as Record<string, unknown>
  delete out.$schema
  return out
}

/**
 * Asks for JSON matching a schema. Works with any provider because it does not
 * rely on provider JSON modes. Retries up to `retries` times, telling the model
 * exactly what was wrong.
 */
export async function completeJson<S extends z.ZodType>(
  llm: LlmClient,
  schema: S,
  opts: CompleteOptions & { shape: string; retries?: number }
): Promise<z.infer<S>> {
  const retries = opts.retries ?? 2
  const jsonSchema = jsonSchemaOf(schema)
  const system = `${opts.system}\n\nAnswer with ONE JSON value only, no prose, no markdown. Shape:\n${opts.shape}`
  let prompt = opts.prompt
  let lastError = ''
  for (let attempt = 0; attempt <= retries; attempt++) {
    const text = await llm.complete({
      ...opts,
      system,
      prompt,
      jsonSchema,
      temperature: opts.temperature ?? 0.2
    })
    try {
      const parsed = schema.safeParse(extractJson(text))
      if (parsed.success) return parsed.data
      lastError = parsed.error.issues
        .map((i) => `${i.path.join('.') || 'root'}: ${i.message}`)
        .join('; ')
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err)
    }
    prompt = `${opts.prompt}\n\nYour previous answer was invalid (${lastError}). Reply again with valid JSON only.`
  }
  throw new Error(`The model did not return valid JSON after ${retries + 1} tries: ${lastError}`)
}
