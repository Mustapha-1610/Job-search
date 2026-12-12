import type { CvContent, Profile } from '@shared/types'
import { textToLatex } from './latex'

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const BASE_CSS = `
  @page { size: A4; margin: 14mm 16mm; }
  body { font-family: Charter, 'Bitstream Charter', Georgia, serif; font-size: 10.5pt; color: #111; line-height: 1.35; }
  h1 { font-size: 22pt; font-weight: normal; text-align: center; margin: 0 0 4pt; }
  .head { text-align: center; font-size: 9.5pt; margin-bottom: 10pt; }
  h2 { font-size: 11.5pt; border-bottom: 0.6pt solid #111; margin: 12pt 0 5pt; padding-bottom: 2pt; }
  .entry { margin: 0 0 6pt; } .row { display: flex; justify-content: space-between; gap: 12pt; }
  .dates { white-space: nowrap; } .desc { font-style: italic; } ul { margin: 2pt 0 0; padding-left: 14pt; }
  li { margin: 1.5pt 0; } p { margin: 0 0 8pt; }
`

/** HTML version of a CV, printed to PDF when LaTeX is not available. */
export function cvToHtml(c: CvContent): string {
  const sections = c.sections
    .map(
      (s) => `<h2>${esc(s.title)}</h2>
${s.entries
  .map(
    (
      e
    ) => `<div class="entry"><div class="row"><strong>${esc(e.heading)}</strong><span class="dates">${esc(e.dates)}</span></div>
${e.description ? `<div class="desc">${esc(e.description)}</div>` : ''}
${e.bullets.length ? `<ul>${e.bullets.map((b) => `<li>${esc(b.text)}</li>`).join('')}</ul>` : ''}</div>`
  )
  .join('\n')}
${s.lines.map((l) => `<div>${esc(l.text)}</div>`).join('\n')}`
    )
    .join('\n')
  return `<!doctype html><html><head><meta charset="utf-8"><style>${BASE_CSS}</style></head><body>
<h1>${esc(c.name)}</h1><div class="head">${c.headerLines.map(esc).join(' | ')}</div>${sections}</body></html>`
}

export function letterToHtml(
  letter: string,
  profile: Profile,
  place: string,
  date: string
): string {
  const name = `${profile.firstName} ${profile.lastName}`.trim()
  const contact = [profile.email, profile.phone, profile.city].filter(Boolean).map(esc).join(' | ')
  const paras = letter
    .split(/\n{2,}/)
    .map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`)
    .join('\n')
  return `<!doctype html><html><head><meta charset="utf-8"><style>${BASE_CSS} .meta{text-align:right;margin-bottom:14pt}</style></head><body>
<h1>${esc(name)}</h1><div class="head">${contact}</div><div class="meta">${esc([place, date].filter(Boolean).join(', '))}</div>${paras}</body></html>`
}

/** LaTeX letter in the same font family as the RenderCV CVs. */
export function letterToLatex(
  letter: string,
  profile: Profile,
  place: string,
  date: string
): string {
  const name = textToLatex(`${profile.firstName} ${profile.lastName}`.trim())
  const contact = [profile.email, profile.phone, profile.city]
    .filter(Boolean)
    .map(textToLatex)
    .join(' $|$ ')
  const body = letter
    .split(/\n{2,}/)
    .map((p) => p.split('\n').map(textToLatex).join('\\\\\n'))
    .join('\n\n')
  return `\\documentclass[11pt,a4paper]{article}
\\usepackage[top=2cm,bottom=2cm,left=2.2cm,right=2.2cm]{geometry}
\\usepackage[T1]{fontenc}
\\usepackage[utf8]{inputenc}
\\usepackage{charter}
\\setlength{\\parindent}{0pt}
\\setlength{\\parskip}{8pt}
\\pagestyle{empty}
\\begin{document}
\\begin{center}{\\fontsize{22pt}{22pt}\\selectfont ${name}}\\\\[4pt]{\\small ${contact}}\\end{center}
\\vspace{6pt}
\\begin{flushright}${textToLatex([place, date].filter(Boolean).join(', '))}\\end{flushright}
${body}
\\end{document}
`
}
