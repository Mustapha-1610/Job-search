import { describe, expect, it } from 'vitest'
import { createContext } from '../../src/main/connectors/registry'
import { parseFeed, splitTitle } from '../../src/main/connectors/feed'
import { simplifySeasons } from '../../src/main/connectors/apis'
import {
  companyBoardsConnector,
  pickBoards,
  MAX_BOARDS_PER_SEARCH
} from '../../src/main/connectors/boards'
import type { CompanyBoard } from '../../src/main/connectors/types'
import { guessCountry } from '../../src/shared/countries'
import { sourceCovers, sourceSection } from '../../src/shared/source-sections'
import { trimXml } from '../helpers/recorded-fetch'

const RSS = `<?xml version="1.0"?><rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
<channel><title>Jobs</title>
<item><title>Acme: Support Engineer</title><link>https://example.com/1</link>
<pubDate>Fri, 11 Dec 2026 10:00:00 +0000</pubDate><guid>g1</guid>
<content:encoded><![CDATA[<p>Hello <b>world</b></p>]]></content:encoded></item>
<item><title>Second</title><link>https://example.com/2</link><description>plain</description></item>
</channel></rss>`

const ATOM = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom">
<entry><title>Dev at Foo</title><link href="https://example.com/a" rel="alternate"/>
<id>tag:a</id><updated>2026-12-10T08:00:00Z</updated><summary>Text</summary></entry></feed>`

describe('parseFeed', () => {
  it('reads RSS 2.0 items with content:encoded', () => {
    const items = parseFeed(RSS)
    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({
      title: 'Acme: Support Engineer',
      link: 'https://example.com/1',
      guid: 'g1'
    })
    expect(items[0]!.description).toContain('world')
    expect(items[0]!.published?.slice(0, 10)).toBe('2026-12-11')
    expect(items[1]!.description).toBe('plain')
  })
  it('reads Atom entries and link href', () => {
    const [e] = parseFeed(ATOM)
    expect(e).toMatchObject({ title: 'Dev at Foo', link: 'https://example.com/a' })
    expect(e!.published?.slice(0, 10)).toBe('2026-12-10')
  })
  it('returns nothing for an empty feed', () => {
    expect(parseFeed('<rss><channel></channel></rss>')).toEqual([])
  })
})

describe('splitTitle', () => {
  it('splits the common job title shapes', () => {
    expect(splitTitle('Backend Developer at Acme', 'at')).toEqual({
      title: 'Backend Developer',
      company: 'Acme'
    })
    expect(splitTitle('Acme: Backend Developer', 'colon')).toEqual({
      title: 'Backend Developer',
      company: 'Acme'
    })
    expect(splitTitle('Designer @ Foo Ltd', 'atsign')).toEqual({
      title: 'Designer',
      company: 'Foo Ltd'
    })
    expect(splitTitle('Support Agent - Bar', 'dash')).toEqual({
      title: 'Support Agent',
      company: 'Bar'
    })
    expect(splitTitle('No company here', 'at')).toEqual({ title: 'No company here', company: '' })
  })
})

describe('guessCountry', () => {
  it('knows cities, native names and US state codes', () => {
    expect(guessCountry('Milano, Lombardia')).toBe('IT')
    expect(guessCountry('Kraków')).toBe('PL')
    expect(guessCountry('Deutschland')).toBe('DE')
    expect(guessCountry('Austin, TX')).toBe('US')
    expect(guessCountry('San Francisco, CA')).toBe('US')
    expect(guessCountry('Toronto, ON')).toBe('CA')
  })
})

describe('pickBoards', () => {
  const b = (slug: string, countries: string[], counts?: Record<string, number>): CompanyBoard => ({
    company: slug,
    ats: 'greenhouse',
    slug,
    countries,
    sectors: [],
    ...(counts ? { counts } : {})
  })
  it('keeps boards hiring in the chosen countries, most jobs first', () => {
    const all = [
      b('a', ['US']),
      b('b', ['IT'], { IT: 3 }),
      b('c', ['IT', 'FR'], { IT: 10, FR: 1 }),
      b('r', ['REMOTE'])
    ]
    expect(pickBoards(all, { countries: ['IT'], workModes: [] }).map((x) => x.slug)).toEqual([
      'c',
      'b'
    ])
    expect(
      pickBoards(all, { countries: ['IT'], workModes: ['remote'] }).map((x) => x.slug)
    ).toEqual(['c', 'r', 'b'])
  })
  it('gives every chosen country its share when there are too many boards', () => {
    const us = Array.from({ length: MAX_BOARDS_PER_SEARCH }, (_, i) =>
      b(`us${i}`, ['US'], { US: 900 })
    )
    const fr = Array.from({ length: 200 }, (_, i) => b(`fr${i}`, ['FR'], { FR: 2 }))
    const picked = pickBoards([...us, ...fr], { countries: ['US', 'FR'], workModes: [] })
    expect(picked.filter((x) => x.countries.includes('FR'))).toHaveLength(200)
  })
  it('caps how many boards one search reads', () => {
    const many = Array.from({ length: MAX_BOARDS_PER_SEARCH + 50 }, (_, i) => b(`s${i}`, ['DE']))
    expect(pickBoards(many, { countries: ['DE'], workModes: [] })).toHaveLength(
      MAX_BOARDS_PER_SEARCH
    )
  })
})

describe('internship lists and full ads', () => {
  it('follows the season of the Simplify list', () => {
    expect(simplifySeasons(new Date('2026-12-30'))[0]).toBe('SimplifyJobs/Summer2027-Internships')
    expect(simplifySeasons(new Date('2027-05-01'))[0]).toBe('SimplifyJobs/Summer2027-Internships')
    expect(simplifySeasons(new Date('2027-08-01'))).toEqual([
      'SimplifyJobs/Summer2028-Internships',
      'SimplifyJobs/Summer2027-Internships'
    ])
  })
  it('reads the text SmartRecruiters leaves out of its lists', async () => {
    const asked: string[] = []
    const fake = (async (url: string) => {
      asked.push(url)
      return Response.json({
        jobAd: {
          sections: {
            jobDescription: { text: '<p>Stage de 6 mois</p>' },
            qualifications: { text: 'React' }
          }
        }
      })
    }) as unknown as typeof fetch
    const ctx = createContext(new AbortController().signal, () => {}, fake)
    const boards = companyBoardsConnector(() => [])
    expect(await boards.details!('sr:Acme:744', ctx)).toBe('Stage de 6 mois\n\nReact')
    expect(asked).toEqual(['https://api.smartrecruiters.com/v1/companies/Acme/postings/744'])
    expect(await boards.details!('gh:acme:1', ctx)).toBeNull()
  })
})

describe('source sections', () => {
  it('groups sources by region and niche', () => {
    expect(sourceSection({ kind: 'remote_feed', regions: 'global' })).toBe('remote')
    expect(sourceSection({ kind: 'public_service', regions: ['DE'] })).toBe('europe')
    expect(sourceSection({ kind: 'job_board', regions: ['BR'] })).toBe('americas')
    expect(sourceSection({ kind: 'job_board', regions: 'global', tags: ['tech'] })).toBe('niche')
    expect(sourceSection({ kind: 'job_board', regions: ['US'], tags: ['internships'] })).toBe(
      'internships'
    )
    expect(sourceSection({ kind: 'ats', regions: 'global' })).toBe('companies')
    expect(sourceSection({ kind: 'user', regions: 'global' })).toBe('user')
  })
  it('filters by country', () => {
    expect(sourceCovers({ regions: ['ES'] }, 'IT')).toBe(false)
    expect(sourceCovers({ regions: 'global' }, 'IT')).toBe(true)
  })
})

describe('trimXml', () => {
  it('keeps the first items and the closing tags', () => {
    const xml = `<rss><channel>${[1, 2, 3, 4].map((i) => `<item><title>${i}</title></item>`).join('')}</channel></rss>`
    const out = trimXml(xml, 2)
    expect(parseFeed(out).map((i) => i.title)).toEqual(['1', '2'])
  })
})
