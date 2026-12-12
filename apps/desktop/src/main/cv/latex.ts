import type { CvBullet, CvContent, CvEntry, CvSection } from '@shared/types'

/**
 * LaTeX CV parser and writer.
 *
 * The parser never edits the preamble or layout. It finds the editable spans
 * (bullet items and free lines such as skills) and gives each a stable id, so
 * tailoring can return small edits that are written back exactly in place.
 * Tuned for RenderCV-style CVs (twocolentry / onecolentry / highlights) and
 * falls back to plain \section + \item for other templates.
 */

interface Span {
  id: string
  /** Start of the whole chunk (at "\item" for bullets). */
  chunkStart: number
  /** Start/end of the editable text. */
  textStart: number
  textEnd: number
  /** Group id for reorderable items (one itemize/highlights block). */
  group: string
  kind: 'bullet' | 'line'
}

export interface ParsedLatex {
  content: CvContent
  spans: Span[]
}

/** Finds the end index of a balanced {...} group starting at `open` (which must be '{'). */
function matchBrace(src: string, open: number): number {
  let depth = 0
  for (let i = open; i < src.length; i++) {
    const ch = src[i]
    if (ch === '\\') {
      i++
      continue
    }
    if (ch === '{') depth++
    else if (ch === '}') {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}

/** Converts a LaTeX snippet to readable plain text. */
export function latexToText(s: string): string {
  let out = s.replace(/(?<!\\)%.*$/gm, '')
  // \href{url}{text} -> text ; \hrefWithoutArrow likewise
  out = out.replace(/\\href(?:WithoutArrow)?\{[^}]*\}\{([^}]*)\}/g, '$1')
  for (let i = 0; i < 3; i++) {
    out = out.replace(
      /\\(?:textbf|textit|emph|underline|mbox|textsc|texttt|small|large)\{([^{}]*)\}/g,
      '$1'
    )
  }
  out = out
    .replace(/\\(%|&|#|\$|_|\{|\})/g, '$1')
    .replace(/~/g, ' ')
    .replace(/---/g, '—')
    .replace(/--/g, '–')
    .replace(/\\\\/g, ' ')
    .replace(/\\[a-zA-Z]+\*?(\[[^\]]*\])?(\{[^{}]*\})?/g, (m, _o, arg: string | undefined) =>
      arg ? arg.slice(1, -1) : ''
    )
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return out
}

/** Escapes plain text for safe insertion into LaTeX. */
export function textToLatex(s: string): string {
  return s
    .replace(/\\/g, '\\textbackslash{}')
    .replace(/([%&#$_{}])/g, '\\$1')
    .replace(/\^/g, '\\textasciicircum{}')
    .replace(/~/g, '\\textasciitilde{}')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

/** Splits "\textbf{Label:} rest" into the locked label and the editable rest. */
function splitLabel(raw: string): { labelLen: number } {
  const m = raw.match(/^\s*\\textbf\{[^}]*\}\s*/)
  return { labelLen: m ? m[0].length : 0 }
}

function trimSpan(src: string, start: number, end: number): [number, number] {
  while (start < end && /\s/.test(src[start]!)) start++
  while (end > start && /\s/.test(src[end - 1]!)) end--
  return [start, end]
}

function parseItems(
  src: string,
  from: number,
  to: number,
  idPrefix: string,
  spans: Span[]
): CvBullet[] {
  const bullets: CvBullet[] = []
  const blockRe =
    /\\begin\{(highlights|highlightsforbulletentries|itemize|enumerate)\}(\[[^\]]*\])?/g
  blockRe.lastIndex = from
  let block: RegExpExecArray | null
  let g = 0
  while ((block = blockRe.exec(src)) && block.index < to) {
    const envEnd = src.indexOf(`\\end{${block[1]}}`, block.index)
    if (envEnd < 0 || envEnd > to) break
    const group = `${idPrefix}g${g++}`
    const itemRe = /\\item\b/g
    itemRe.lastIndex = block.index + block[0].length
    const starts: number[] = []
    let m: RegExpExecArray | null
    while ((m = itemRe.exec(src)) && m.index < envEnd) starts.push(m.index)
    starts.forEach((s, k) => {
      const next = k + 1 < starts.length ? starts[k + 1]! : envEnd
      const [ts, te] = trimSpan(src, s + 5, next)
      const id = `${idPrefix}b${bullets.length}`
      spans.push({ id, chunkStart: s, textStart: ts, textEnd: te, group, kind: 'bullet' })
      bullets.push({ id, text: latexToText(src.slice(ts, te)) })
    })
    blockRe.lastIndex = envEnd
  }
  return bullets
}

export function parseLatexCv(src: string): ParsedLatex {
  const spans: Span[] = []
  const docStart = src.indexOf('\\begin{document}')
  const bodyStart = docStart >= 0 ? docStart : 0
  const bodyEnd = src.indexOf('\\end{document}') >= 0 ? src.indexOf('\\end{document}') : src.length

  // Name + header lines
  let name = ''
  const headerLines: string[] = []
  const header = src.slice(bodyStart, bodyEnd).match(/\\begin\{header\}([\s\S]*?)\\end\{header\}/)
  if (header) {
    const nm = header[1]!.match(/\\selectfont\s+([^\n\\]+)/)
    if (nm) name = nm[1]!.trim()
    for (const mb of header[1]!.matchAll(/\\mbox\{/g)) {
      const open = mb.index! + mb[0].length - 1
      const close = matchBrace(header[1]!, open)
      if (close > 0) headerLines.push(latexToText(header[1]!.slice(open + 1, close)))
    }
  } else {
    const nm = src.slice(bodyStart, bodyEnd).match(/\\(?:name|author)\{([^}]*)\}/)
    if (nm) name = latexToText(nm[1]!)
  }

  // Sections
  const secRe = /\\section\*?\{([^}]*)\}/g
  secRe.lastIndex = bodyStart
  const secs: { title: string; start: number }[] = []
  let sm: RegExpExecArray | null
  while ((sm = secRe.exec(src)) && sm.index < bodyEnd)
    secs.push({ title: latexToText(sm[1]!), start: sm.index + sm[0].length })

  const sections: CvSection[] = secs.map((sec, i) => {
    const end = i + 1 < secs.length ? secs[i + 1]!.start : bodyEnd
    const sid = `s${i}`
    const entries: CvEntry[] = []
    const lines: CvBullet[] = []

    const entryRe = /\\begin\{(twocolentry|threecolentry)\}(\[[^\]]*\])?\{/g
    entryRe.lastIndex = sec.start
    const entryStarts: { at: number; dates: string; headStart: number; headEnd: number }[] = []
    let em: RegExpExecArray | null
    while ((em = entryRe.exec(src)) && em.index < end) {
      const open = em.index + em[0].length - 1
      const close = matchBrace(src, open)
      const endTag = src.indexOf(`\\end{${em[1]}}`, close)
      entryStarts.push({
        at: em.index,
        dates: latexToText(src.slice(open + 1, close)),
        headStart: close + 1,
        headEnd: endTag
      })
    }

    if (entryStarts.length > 0) {
      entryStarts.forEach((es, k) => {
        const eEnd = k + 1 < entryStarts.length ? entryStarts[k + 1]!.at : end
        const eid = `${sid}e${k}`
        const after = src.slice(es.headEnd, eEnd)
        const desc = after.match(/\\textit\{([^}]*)\}/)
        // A plain onecolentry line right after the heading (e.g. university name)
        const sub = after.match(/\\begin\{onecolentry\}\s*([^\\\s][^\n]*)\n/)
        entries.push({
          id: eid,
          heading:
            latexToText(src.slice(es.headStart, es.headEnd)) +
            (sub ? ` · ${latexToText(sub[1]!)}` : ''),
          dates: es.dates,
          description: desc ? latexToText(desc[1]!) : '',
          bullets: parseItems(src, es.headEnd, eEnd, eid, spans)
        })
      })
    } else {
      // Free lines (summary, skills): each onecolentry, or the plain paragraph.
      const lineRe = /\\begin\{onecolentry\}([\s\S]*?)\\end\{onecolentry\}/g
      lineRe.lastIndex = sec.start
      let lm: RegExpExecArray | null
      let found = false
      while ((lm = lineRe.exec(src)) && lm.index < end) {
        found = true
        const innerStart = lm.index + '\\begin{onecolentry}'.length
        const inner = lm[1]!
        if (/\\begin\{(highlights|itemize)/.test(inner)) {
          lines.push(...parseItems(src, innerStart, innerStart + inner.length, `${sid}l`, spans))
          continue
        }
        const { labelLen } = splitLabel(inner)
        const [ts, te] = trimSpan(src, innerStart + labelLen, innerStart + inner.length)
        const id = `${sid}l${lines.length}`
        spans.push({
          id,
          chunkStart: ts,
          textStart: ts,
          textEnd: te,
          group: `${sid}lines`,
          kind: 'line'
        })
        const label = latexToText(inner.slice(0, labelLen))
        lines.push({ id, text: (label ? label + ' ' : '') + latexToText(src.slice(ts, te)) })
      }
      if (!found) lines.push(...parseItems(src, sec.start, end, `${sid}l`, spans))
    }
    return { id: sid, title: sec.title, entries, lines }
  })

  return { content: { name, headerLines, sections }, spans }
}

// ---- edits ----

export type CvEdit =
  | { op: 'rewrite'; id: string; text: string }
  | { op: 'drop'; id: string }
  | { op: 'reorder'; ids: string[] }

/** Label prefix of a line ("Languages:") is locked; only the rest is replaced. */
function lineLabel(text: string): string {
  const m = text.match(/^([^:]{1,40}:)\s/)
  return m ? m[1]! : ''
}

/**
 * Applies edits to the LaTeX source and returns the new source. Unknown ids
 * are ignored. Reorder only moves items within their own block.
 */
export function applyLatexEdits(src: string, edits: CvEdit[]): string {
  const { spans, content } = parseLatexCv(src)
  const byId = new Map(spans.map((s) => [s.id, s]))
  const texts = new Map<string, string | null>() // null = drop
  const lineTexts = new Map(content.sections.flatMap((s) => s.lines).map((l) => [l.id, l.text]))
  for (const e of edits) {
    if (e.op === 'rewrite' && byId.has(e.id)) {
      const span = byId.get(e.id)!
      let text = e.text
      if (span.kind === 'line') {
        const label = lineLabel(lineTexts.get(e.id) ?? '')
        if (label && text.startsWith(label)) text = text.slice(label.length)
      }
      texts.set(e.id, textToLatex(text))
    } else if (e.op === 'drop' && byId.has(e.id) && byId.get(e.id)!.kind === 'bullet') {
      texts.set(e.id, null)
    }
  }

  // Build replacement chunks per span (whole chunk for bullets so reorder/drop work).
  type Rep = { start: number; end: number; text: string }
  const reps: Rep[] = []
  const groups = new Map<string, Span[]>()
  for (const s of spans) {
    if (!groups.has(s.group)) groups.set(s.group, [])
    groups.get(s.group)!.push(s)
  }
  const chunkText = (s: Span): string | null => {
    const t = texts.has(s.id) ? texts.get(s.id)! : src.slice(s.textStart, s.textEnd)
    if (t === null) return null
    return s.kind === 'bullet' ? `\\item ${t}` : t
  }
  for (const [, members] of groups) {
    const reorder = edits.find(
      (e): e is Extract<CvEdit, { op: 'reorder' }> =>
        e.op === 'reorder' &&
        e.ids.length > 1 &&
        e.ids.every((id) => members.some((m) => m.id === id))
    )
    let order = members
    if (reorder && members[0]!.kind === 'bullet') {
      const picked = reorder.ids.map((id) => members.find((m) => m.id === id)!)
      const rest = members.filter((m) => !reorder.ids.includes(m.id))
      order = [...picked, ...rest]
    }
    members.forEach((slot, idx) => {
      const from = order[idx]!
      const text = chunkText(from)
      const start = slot.kind === 'bullet' ? slot.chunkStart : slot.textStart
      reps.push({ start, end: slot.textEnd, text: text ?? '' })
    })
  }
  reps.sort((a, b) => b.start - a.start)
  let out = src
  for (const r of reps) {
    out = out.slice(0, r.start) + r.text + out.slice(r.end)
  }
  // Remove blank lines left by dropped items inside lists.
  return out.replace(/\n[ \t]*\n(?=[ \t]*\\(item|end\{(highlights|itemize)))/g, '\n')
}

/** Flat list of all editable texts with ids, used in prompts. */
export function editableTexts(content: CvContent): { id: string; section: string; text: string }[] {
  return content.sections.flatMap((s) => [
    ...s.entries.flatMap((e) =>
      e.bullets.map((b) => ({ id: b.id, section: `${s.title} / ${e.heading}`, text: b.text }))
    ),
    ...s.lines.map((l) => ({ id: l.id, section: s.title, text: l.text }))
  ])
}

/** Plain-text rendering of a CV (for prompts and the fact guard). */
export function contentToText(c: CvContent): string {
  const parts = [c.name, ...c.headerLines]
  for (const s of c.sections) {
    parts.push(`\n## ${s.title}`)
    for (const e of s.entries) {
      parts.push(`${e.heading}${e.dates ? ` (${e.dates})` : ''}`)
      if (e.description) parts.push(e.description)
      for (const b of e.bullets) parts.push(`- ${b.text}`)
    }
    for (const l of s.lines) parts.push(l.text)
  }
  return parts.join('\n')
}
