import { describe, expect, it } from 'vitest'
import { applicationsCsv } from '../../src/main/ipc/csv'
import type { ApplicationWithJob } from '../../src/shared/types'

const app = (over: Partial<ApplicationWithJob['job']>, notes = ''): ApplicationWithJob =>
  ({
    createdAt: '2026-12-10T09:00:00.000Z',
    submittedAt: '2026-12-11T10:00:00.000Z',
    status: 'submitted',
    applyMode: 'auto',
    pdfPath: '/tmp/cv.pdf',
    coverLetterPdfPath: null,
    notes,
    job: {
      company: 'Acme',
      title: 'Engineer',
      country: 'FR',
      city: 'Paris',
      url: 'https://x.test/1',
      ...over
    }
  }) as unknown as ApplicationWithJob

/** Minimal RFC 4180 reader, the way Excel and Numbers split the file. */
function parse(csv: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cur = ''
  let q = false
  for (let i = 0; i < csv.length; i++) {
    const ch = csv[i]
    if (q) {
      if (ch === '"' && csv[i + 1] === '"') {
        cur += '"'
        i++
      } else if (ch === '"') q = false
      else cur += ch
    } else if (ch === '"') q = true
    else if (ch === ',') {
      row.push(cur)
      cur = ''
    } else if (ch === '\r' && csv[i + 1] === '\n') {
      row.push(cur)
      rows.push(row)
      row = []
      cur = ''
      i++
    } else cur += ch
  }
  return rows
}

const at = (rows: string[][], r: number): string[] => rows[r] ?? []

describe('applications CSV export', () => {
  it('starts with a UTF-8 BOM, uses CRLF and keeps accents', () => {
    const csv = applicationsCsv([app({ company: 'Société Générale', city: 'Île-de-France' })])
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    expect(csv.endsWith('\r\n')).toBe(true)
    const rows = parse(csv.slice(1))
    expect(at(rows, 0)[0]).toBe('Date')
    expect(at(rows, 1).slice(0, 5)).toEqual([
      '2026-12-11',
      'Société Générale',
      'Engineer',
      'FR',
      'Île-de-France'
    ])
  })

  it('quotes commas, quotes and line breaks so columns stay aligned', () => {
    const rows = parse(
      applicationsCsv([
        app({ title: 'Support, "L2"' }, 'Called back.\nInterview Monday; bring ID')
      ]).slice(1)
    )
    expect(at(rows, 1)).toHaveLength(at(rows, 0).length)
    expect(at(rows, 1)[2]).toBe('Support, "L2"')
    expect(at(rows, 1)[10]).toBe('Called back.\nInterview Monday; bring ID')
  })

  it('neutralises formulas from scraped job data', () => {
    const rows = parse(
      applicationsCsv([
        app({ company: '=HYPERLINK("http://evil.test","x")', title: '+1 Dev', city: '@SUM(A1)' })
      ]).slice(1)
    )
    expect(at(rows, 1)[1]).toBe(`'=HYPERLINK("http://evil.test","x")`)
    expect(at(rows, 1)[2]).toBe("'+1 Dev")
    expect(at(rows, 1)[4]).toBe("'@SUM(A1)")
  })
})
