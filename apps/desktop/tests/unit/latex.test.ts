import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { applyLatexEdits, latexToText, parseLatexCv, textToLatex } from '../../src/main/cv/latex'
import { countPdfPages } from '../../src/main/cv/tectonic'

it('counts the pages of a Tectonic PDF (compressed page objects)', async () => {
  const pdf = readFileSync(join(__dirname, '../fixtures/cv/swe-tectonic.pdf'))
  expect(await countPdfPages(pdf)).toBe(1)
})

const fixture = (name: string): string =>
  readFileSync(join(__dirname, '../fixtures/cv', name), 'utf8')

describe('LaTeX CV parser', () => {
  const swe = fixture('swe.tex')

  it('reads name, header, sections, entries, bullets and skill lines', () => {
    const { content } = parseLatexCv(swe)
    expect(content.name).toBe('Alex Martin')
    expect(content.headerLines).toContain('Lyon, France')
    expect(content.sections.map((s) => s.title)).toEqual([
      'Education',
      'Experience',
      'Skills & Languages'
    ])
    const exp = content.sections[1]!
    expect(exp.entries).toHaveLength(2)
    expect(exp.entries[0]!.dates).toBe('Aug 2024 – Mar 2026')
    expect(exp.entries[0]!.heading).toContain('Software Engineer')
    expect(exp.entries[0]!.description).toBe('Online marketplace for booking local services.')
    // Commands in the first onecolentry are not a subtitle line.
    expect(exp.entries[0]!.heading).not.toContain('Online marketplace')
    expect(exp.entries[1]!.heading).toBe('Full-Stack Developer Intern, Sample Labs, Lyon, France')
    expect(content.sections[0]!.entries[0]!.heading).toContain('· Example University')
    expect(exp.entries[0]!.bullets[0]!.text).toBe(
      'Cut API response times by 40% across more than 15 endpoints by optimizing PostgreSQL queries.'
    )
    const skills = content.sections[2]!.lines
    expect(skills).toHaveLength(3)
    expect(skills[0]!.text.startsWith('Languages & Frameworks:')).toBe(true)
  })

  it('reads a CV with a profile summary', () => {
    const { content } = parseLatexCv(fixture('support.tex'))
    expect(content.sections[0]!.title).toBe('Profile')
    expect(content.sections[0]!.lines[0]!.text).toMatch(/^Customer support agent/)
    expect(content.sections[1]!.entries[0]!.bullets).toHaveLength(3)
  })

  it('round-trips with no edits', () => {
    expect(applyLatexEdits(swe, [])).toBe(swe)
  })

  it('rewrites a bullet in place and escapes LaTeX characters', () => {
    const out = applyLatexEdits(swe, [
      { op: 'rewrite', id: 's1e0b1', text: 'Led a 5-person team & reviewed 100% of code' }
    ])
    expect(out).toContain('\\item Led a 5-person team \\& reviewed 100\\% of code')
    expect(out.startsWith(swe.slice(0, swe.indexOf('\\begin{document}')))).toBe(true)
    const { content } = parseLatexCv(out)
    expect(content.sections[1]!.entries[0]!.bullets[1]!.text).toBe(
      'Led a 5-person team & reviewed 100% of code'
    )
  })

  it('drops and reorders bullets within one block', () => {
    const out = applyLatexEdits(swe, [
      { op: 'reorder', ids: ['s1e0b3', 's1e0b0'] },
      { op: 'drop', id: 's1e0b2' }
    ])
    const bullets = parseLatexCv(out).content.sections[1]!.entries[0]!.bullets.map((b) => b.text)
    expect(bullets).toHaveLength(3)
    expect(bullets[0]).toMatch(/real-time chat/)
    expect(bullets[1]).toMatch(/Cut API/)
    expect(out).not.toMatch(/Stripe payments/)
  })

  it('keeps the bold label of a skills line locked', () => {
    const out = applyLatexEdits(swe, [
      { op: 'rewrite', id: 's2l0', text: 'Languages & Frameworks: React, TypeScript, Node.js' }
    ])
    expect(out).toContain('\\textbf{Languages \\& Frameworks:} React, TypeScript, Node.js')
  })

  it('converts between LaTeX and text', () => {
    expect(latexToText('\\textbf{Hi} 40\\% \\& more')).toBe('Hi 40% & more')
    expect(textToLatex('50% & $5_x')).toBe('50\\% \\& \\$5\\_x')
  })
})

it('imports a PDF CV as text with sections', async () => {
  const { importCv } = await import('../../src/main/cv/import')
  const pdf = readFileSync(join(__dirname, '../fixtures/cv/swe-tectonic.pdf'))
  const cv = await importCv(pdf, 'cv.pdf')
  expect(cv.format).toBe('pdf')
  expect(cv.source).toMatch(/Experience/i)
  expect(cv.content.sections.length).toBeGreaterThan(1)
})
