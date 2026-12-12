import { describe, expect, it } from 'vitest'
import { applyModeFor, boardFromUrl, detectAts } from '../../src/main/connectors/ats'
import { checkPlatform, parseRobots } from '../../src/main/platform/check'

const pages = (map: Record<string, string>) => async (url: string) => {
  if (url in map) return map[url]!
  throw new Error('fetch failed')
}

const JSONLD_PAGE = `<html><head><script type="application/ld+json">
{"@context":"https://schema.org","@type":"JobPosting","title":"Support agent","hiringOrganization":{"name":"Example"}}
</script></head><body></body></html>`

describe('add a platform by URL', () => {
  it('LinkedIn is manual only with the reason', async () => {
    const r = await checkPlatform('https://www.linkedin.com/jobs/', pages({}))
    expect(r.verdict).toBe('manual_only')
    expect(r.reasonKey).toBe('platform.reason.linkedin')
    expect(r.canAdd).toBe(false)
  })

  it('a Greenhouse board is search and apply', async () => {
    const r = await checkPlatform('https://boards.greenhouse.io/examplecorp', pages({}))
    expect(r.verdict).toBe('search_and_apply')
    expect(r.canAdd).toBe(true)
    expect(r.atsType).toBe('greenhouse')
  })

  it('a site with JSON-LD job pages is search only', async () => {
    const r = await checkPlatform(
      'https://careers.example.org/jobs/1',
      pages({
        'https://careers.example.org/robots.txt': '',
        'https://careers.example.org/jobs/1': JSONLD_PAGE
      })
    )
    expect(r.verdict).toBe('search_only')
    expect(r.reasonKey).toBe('platform.reason.jsonLd')
  })

  it('a careers page that embeds a Lever board is search and apply', async () => {
    const html = '<a href="https://jobs.lever.co/examplecorp/abc">Jobs</a>'
    const r = await checkPlatform(
      'https://example.org/careers',
      pages({ 'https://example.org/robots.txt': '', 'https://example.org/careers': html })
    )
    expect(r.verdict).toBe('search_and_apply')
    expect(r.detail).toBe('lever:examplecorp')
  })

  it('robots.txt that disallows the path is respected', async () => {
    const r = await checkPlatform(
      'https://blocked.example/jobs',
      pages({ 'https://blocked.example/robots.txt': 'User-agent: *\nDisallow: /jobs' })
    )
    expect(r.reasonKey).toBe('platform.reason.robots')
  })

  it('an unknown or unreachable site is not supported and does not crash', async () => {
    const r1 = await checkPlatform(
      'https://nothing.example/',
      pages({
        'https://nothing.example/robots.txt': '',
        'https://nothing.example/': '<html></html>'
      })
    )
    expect(r1.verdict).toBe('not_supported')
    const r2 = await checkPlatform('https://down.example/', pages({}))
    expect(r2.verdict).toBe('not_supported')
    const r3 = await checkPlatform('not a url at all %%', pages({}))
    expect(r3.verdict).toBe('not_supported')
  })

  it('parses robots rules with the longest match', () => {
    expect(parseRobots('User-agent: *\nDisallow: /\nAllow: /jobs', '/jobs/1')).toBe(true)
    expect(parseRobots('User-agent: other\nDisallow: /', '/jobs')).toBe(true)
  })
})

describe('apply mode badges', () => {
  it('detects ATS from apply links', () => {
    expect(detectAts('https://boards.greenhouse.io/acme/jobs/123')).toBe('greenhouse')
    expect(detectAts('https://jobs.lever.co/acme/1234-abcd/apply')).toBe('lever')
    expect(detectAts('https://www.linkedin.com/jobs/view/1')).toBe('linkedin')
    expect(applyModeFor('greenhouse')).toBe('auto')
    expect(applyModeFor('lever')).toBe('auto')
    expect(applyModeFor('workable')).toBe('assisted')
    expect(applyModeFor('linkedin')).toBe('manual')
    expect(applyModeFor('indeed')).toBe('manual')
    expect(applyModeFor('unknown')).toBe('manual')
    expect(boardFromUrl('https://jobs.ashbyhq.com/acme/abc')).toEqual({
      ats: 'ashby',
      slug: 'acme'
    })
  })
})
