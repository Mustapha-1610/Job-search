import { describe, expect, it } from 'vitest'
import { autoFix, lintText } from '../../src/main/writing/humanizer'
import { checkFacts } from '../../src/main/writing/factGuard'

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
})
