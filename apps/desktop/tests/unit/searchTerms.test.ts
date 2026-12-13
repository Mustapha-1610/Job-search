import { describe, expect, it } from 'vitest'
import { findTitle } from '@shared/jobTitles'
import type { JobTarget } from '@shared/types'
import { explainQuery, refineEmployment } from '../../src/main/connectors/util'
import type { NormalizedJob, SearchQuery } from '../../src/main/connectors/types'
import { topTerms } from '../../src/main/connectors/types'
import { targetKeywords } from '../../src/main/search/keywords'
import { buildQuery } from '../../src/main/search/service'

const target = (label: string, keywords: string[] = []): JobTarget => ({
  id: 1,
  label,
  keywords,
  excludeKeywords: [],
  cvId: null
})

const job = (over: Partial<NormalizedJob>): NormalizedJob => ({
  sourceId: 'x',
  sourceJobId: '1',
  url: '',
  applyUrl: '',
  company: 'Acme',
  title: 'Backend Developer',
  country: 'REMOTE',
  city: '',
  workMode: 'remote',
  employmentType: 'full_time',
  postedAt: new Date().toISOString(),
  salaryText: '',
  description: '',
  atsType: 'unknown',
  applyMode: 'manual',
  ...over
})

describe('standard job titles', () => {
  it('finds a title in any of its languages', () => {
    expect(findTitle('Software engineer')?.id).toBe('software-engineer')
    expect(findTitle('ingénieur logiciel')?.id).toBe('software-engineer')
    expect(findTitle('Operatore assistenza clienti')?.id).toBe('customer-support')
    expect(findTitle('Underwater basket weaver')).toBeUndefined()
  })

  it('searches the words sites use, not only the label', () => {
    const words = targetKeywords(target('Software engineer'))
    expect(words).toEqual(
      expect.arrayContaining(['developer', 'backend', 'full stack', 'sviluppatore'])
    )
    expect(targetKeywords(target('Underwater basket weaver'))).toEqual(['Underwater basket weaver'])
  })

  it('interleaves the main words of each target', () => {
    const q = buildQuery(
      {
        targetIds: [1, 2],
        countries: ['IT'],
        workModes: [],
        employmentTypes: [],
        postedWithin: '7d',
        includeKeywords: [],
        excludeKeywords: []
      },
      [target('Software engineer'), { ...target('Customer support agent'), id: 2 }]
    )
    expect(topTerms(q, 1, 4)).toEqual(['Software engineer', 'Customer support agent'])
    expect(q.titles[1]?.remotive).toBe('customer-support')
  })
})

describe('filters', () => {
  it('a title like "Backend Developer" matches the software engineer target', () => {
    const q = buildQuery(
      {
        targetIds: [1],
        countries: ['REMOTE'],
        workModes: [],
        employmentTypes: [],
        postedWithin: 'any',
        includeKeywords: [],
        excludeKeywords: []
      },
      [target('Software engineer')]
    ) as SearchQuery
    expect(explainQuery(job({}), q)).toBeNull()
    expect(explainQuery(job({ title: 'Accountant' }), q)).toBe('keywords')
  })

  it('says which filter removed a job', () => {
    const base: SearchQuery = {
      targetIds: [],
      countries: ['REMOTE'],
      workModes: [],
      employmentTypes: ['internship'],
      postedWithin: '3d',
      includeKeywords: [],
      excludeKeywords: [],
      keywords: [],
      since: new Date(Date.now() - 3 * 86_400_000),
      titles: []
    }
    expect(explainQuery(job({}), base)).toBe('employment')
    expect(explainQuery(job({ postedAt: '2020-01-01T00:00:00Z' }), base)).toBe('date')
  })

  it('reads internships and part-time from the title when the feed says full-time', () => {
    expect(refineEmployment('full_time', 'Software Engineering Intern', '')).toBe('internship')
    expect(refineEmployment('full_time', 'Stage - Développeur web (6 mois)', '')).toBe('internship')
    expect(refineEmployment('full_time', 'Tirocinio sviluppatore', '')).toBe('internship')
    expect(refineEmployment('full_time', 'Customer Support (Part-time)', '')).toBe('part_time')
    expect(
      refineEmployment('unknown', 'Support agent', 'This is a part-time role, 20 hours per week.')
    ).toBe('part_time')
    expect(refineEmployment('full_time', 'Internal Tools Engineer', '')).toBe('full_time')
  })
})
