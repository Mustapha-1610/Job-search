import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import type { LlmClient } from '../../src/main/ai/client'
import { parseLatexCv } from '../../src/main/cv/latex'
import { prepareApplication } from '../../src/main/writing/pipeline'
import { DEFAULT_SETTINGS, EMPTY_PROFILE, type Cv, type Job } from '../../src/shared/types'

const SHORT =
  'Dear Hiring Team,\n\nI am applying for the Software Engineer role at Carrot.\n\nKind regards,\nAlex Martin'
const LONG = [
  'Dear Hiring Team,',
  'I am applying for the Software Engineer role at Carrot, because the ad asks for someone who ships web features end to end.',
  'At Example Corp I cut API response times by 40% across more than 15 endpoints by optimizing PostgreSQL queries. For four months I also led a 5-person development team as interim tech lead, which meant planning work, reviewing code and keeping releases on schedule.',
  'Payments were part of my work too. Stripe now handles the subscription and donation flows I integrated, and a real-time chat I built runs on Supabase subscriptions.',
  'Before that, during my internship at Sample Labs, my main project was an auction platform with React, Next.js, Node.js and MongoDB. Later in that internship a Gemini chatbot I added started answering product questions during live auctions.',
  'TypeScript, SQL and Docker are the tools I use every day, and English is my working language at C1 level. Carrot builds products used by many people, so careful testing and clear code reviews matter to me as much as speed.',
  'My start date is flexible, so a short call about the role would suit me well.',
  'Kind regards,',
  'Alex Martin'
].join('\n\n')

it('asks the model again when the letter is too short', async () => {
  const prompts: string[] = []
  const llm: LlmClient = {
    label: 'fake',
    tier: 'small',
    complete: async ({ system, prompt }) => {
      const all = `${system}\n${prompt}`
      if (all.includes('"edits"')) return '{"edits": []}'
      if (all.includes('"requirements"'))
        return '{"requirements": [], "mustHaves": [], "contactName": "", "companyFacts": [], "adLanguage": "en", "screeningQuestions": []}'
      prompts.push(prompt)
      return prompt.includes('YOUR PREVIOUS DRAFT') ? LONG : SHORT
    }
  }
  const source = readFileSync(join(__dirname, '../fixtures/cv/swe.tex'), 'utf8')
  const cv: Cv = {
    id: 1,
    label: 'SWE',
    language: 'en',
    format: 'latex',
    source,
    // A content map stored by an older parser must not fail the locked-fields check.
    content: { ...parseLatexCv(source).content, sections: [] },
    review: null,
    createdAt: ''
  }
  const job = {
    id: 1,
    title: 'Software Engineer',
    company: 'Carrot',
    city: '',
    country: 'REMOTE',
    description: 'Build web apps.'
  } as Job
  const out = await prepareApplication(llm, {
    job,
    cv,
    target: null,
    profile: { ...EMPTY_PROFILE, firstName: 'Alex', lastName: 'Martin' },
    settings: DEFAULT_SETTINGS
  })
  expect(prompts.length).toBe(2)
  expect(prompts[1]).toMatch(/has \d+ words; make it/)
  expect(out.checks.find((c) => c.id === 'letterLength')?.ok).toBe(true)
  expect(out.checks.find((c) => c.id === 'locked')?.ok).toBe(true)
})
