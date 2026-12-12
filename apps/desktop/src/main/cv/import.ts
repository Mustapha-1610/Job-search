import { extname } from 'node:path'
import type { CvContent, CvFormat } from '@shared/types'
import { parseLatexCv } from './latex'

export interface ImportedCv {
  format: CvFormat
  source: string
  content: CvContent
}

export async function extractText(
  buffer: Buffer,
  fileName: string
): Promise<{ format: CvFormat; text: string }> {
  const ext = extname(fileName).toLowerCase()
  if (ext === '.tex') return { format: 'latex', text: buffer.toString('utf8') }
  if (ext === '.pdf') {
    const { extractText: pdfText, getDocumentProxy } = await import('unpdf')
    const pdf = await getDocumentProxy(new Uint8Array(buffer))
    const { text } = await pdfText(pdf, { mergePages: true })
    return { format: 'pdf', text: Array.isArray(text) ? text.join('\n') : text }
  }
  if (ext === '.docx') {
    const mammoth = await import('mammoth')
    const { value } = await mammoth.extractRawText({ buffer })
    return { format: 'docx', text: value }
  }
  return { format: 'text', text: buffer.toString('utf8') }
}

/**
 * Turns plain CV text into a basic content map without AI: lines in capitals
 * or short lines followed by content start a section; "-", "•" lines are
 * bullets. The AI parser (cv/ai.ts) improves on this when a model is set.
 */
export function heuristicContent(text: string): CvContent {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  const content: CvContent = { name: lines[0] ?? '', headerLines: [], sections: [] }
  let section = {
    id: 's0',
    title: 'CV',
    entries: [] as CvContent['sections'][number]['entries'],
    lines: [] as { id: string; text: string }[]
  }
  content.sections.push(section)
  for (const line of lines.slice(1)) {
    const isHeading =
      line.length < 40 &&
      (line === line.toUpperCase() ||
        /^(experience|education|skills|projects|profile|summary|languages|expérience|formation|compétences|esperienza|istruzione|competenze)\b/i.test(
          line
        ))
    if (isHeading) {
      section = { id: `s${content.sections.length}`, title: line, entries: [], lines: [] }
      content.sections.push(section)
      continue
    }
    section.lines.push({
      id: `${section.id}l${section.lines.length}`,
      text: line.replace(/^[-•●▪*]\s*/, '')
    })
  }
  if (content.sections[0]!.lines.length === 0 && content.sections.length > 1)
    content.sections.shift()
  return content
}

export async function importCv(buffer: Buffer, fileName: string): Promise<ImportedCv> {
  const { format, text } = await extractText(buffer, fileName)
  if (format === 'latex') return { format, source: text, content: parseLatexCv(text).content }
  return { format, source: text, content: heuristicContent(text) }
}
