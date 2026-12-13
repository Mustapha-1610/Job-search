import { describe, expect, it } from 'vitest'
import { googleJobsUrl, indeedUrl, linkedInUrl, type ExternalQuery } from '@shared/externalSearch'

const q: ExternalQuery = {
  title: 'Software engineer',
  country: 'IT',
  countryName: 'Italy',
  workModes: ['remote', 'hybrid'],
  employmentTypes: ['part_time', 'internship'],
  postedWithin: '7d'
}

describe('external search links', () => {
  it('LinkedIn gets title, place, date, work mode and job type filters', () => {
    const u = new URL(linkedInUrl(q))
    expect(u.host).toBe('www.linkedin.com')
    expect(u.searchParams.get('keywords')).toBe('Software engineer')
    expect(u.searchParams.get('location')).toBe('Italy')
    expect(u.searchParams.get('f_TPR')).toBe('r604800')
    expect(u.searchParams.get('f_WT')).toBe('2,3')
    expect(u.searchParams.get('f_JT')).toBe('P,I')
  })

  it('Indeed uses the country site', () => {
    const u = new URL(indeedUrl(q))
    expect(u.host).toBe('it.indeed.com')
    expect(u.searchParams.get('q')).toBe('Software engineer')
    expect(u.searchParams.get('fromage')).toBe('7')
    expect(u.searchParams.get('jt')).toBe('parttime')
    expect(
      new URL(indeedUrl({ ...q, country: 'TN', countryName: 'Tunisia' })).searchParams.get('l')
    ).toBe('Tunisia')
  })

  it('remote anywhere searches remote jobs', () => {
    const remote = { ...q, country: 'REMOTE', countryName: '' }
    expect(new URL(linkedInUrl(remote)).searchParams.get('f_WT')).toBe('2')
    expect(new URL(linkedInUrl(remote)).searchParams.has('location')).toBe(false)
    expect(new URL(indeedUrl(remote)).searchParams.get('l')).toBe('Remote')
    expect(new URL(googleJobsUrl(remote)).searchParams.get('q')).toContain('remote')
  })
})
