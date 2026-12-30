import * as cheerio from 'cheerio'
import { canonicalJobUrl } from '@shared/jobUrl'
import { z } from 'zod'
import type { LlmClient } from '../ai/client'
import { completeJson } from '../ai/json'
import { applyModeFor, detectAts } from '../connectors/ats'
import type { NormalizedJob } from '../connectors/types'
import { countryFor, finish, isoDate } from '../connectors/util'
import { PROMPTS } from '../prompts'

/**
 * Reads a results page or alert email the user copied from a site the app must
 * not read itself. The user did the browsing; the app only sees the clipboard.
 */

const CHUNK = 12_000
const MAX_CHUNKS = 12

export interface PastedText {
  text: string
  /** Address behind each [L<n>] marker in the text. */
  links: string[]
}

const isPage = (href: string): boolean => /^https?:\/\//i.test(href)

/** Copied HTML (or plain text) as lines of text, with addresses replaced by short markers. */
export function pastedToText(html: string, plain: string): PastedText {
  const links: string[] = []
  const index = new Map<string, number>()
  const mark = (href: string): string => {
    const url = canonicalJobUrl(href)
    let n = index.get(url)
    if (n === undefined) {
      n = links.push(url)
      index.set(url, n)
    }
    return `[L${n}]`
  }
  let text = plain
  if (html.trim()) {
    const $ = cheerio.load(html)
    $('script,style,noscript,svg,head,template').remove()
    $('a[href]').each((_, a) => {
      const href = $(a).attr('href') ?? ''
      if (isPage(href) && $(a).text().trim()) $(a).append(` ${mark(href)} `)
    })
    $('br').replaceWith('\n')
    $('p,div,li,tr,h1,h2,h3,h4,h5,h6,section,article,ul,ol,table').each((_, el) => {
      $(el).prepend('\n').append('\n')
    })
    $('td,span').append(' ')
    text = $.root().text()
  }
  text = text.replace(/https?:\/\/[^\s<>"')\]]+/g, (u) => ` ${mark(u)} `)
  return {
    text: text
      .replace(/\u00a0/g, ' ')
      .split('\n')
      .map((l) => l.replace(/[ \t]+/g, ' ').trim())
      .filter((l, i, a) => l && l !== a[i - 1])
      .join('\n'),
    links
  }
}

/** Splits at line ends; neighbouring parts overlap a little so no ad is cut in half. */
export function splitText(text: string, size = CHUNK, overlap = 600): string[] {
  const out: string[] = []
  for (let from = 0; from < text.length;) {
    let to = Math.min(text.length, from + size)
    if (to < text.length) {
      const nl = text.lastIndexOf('\n', to)
      if (nl > from + size / 2) to = nl
    }
    out.push(text.slice(from, to))
    if (to >= text.length) break
    from = to - overlap
  }
  return out
}

const pastedSchema = z.object({
  jobs: z.array(
    z.object({
      title: z.string(),
      company: z.string().catch(''),
      link: z.string().catch(''),
      location: z.string().catch(''),
      country: z.string().catch(''),
      workMode: z.enum(['remote', 'hybrid', 'onsite', 'unknown']).catch('unknown'),
      contract: z
        .enum(['internship', 'apprenticeship', 'full_time', 'part_time', 'contract', 'unknown'])
        .catch('unknown'),
      posted: z.string().catch(''),
      salary: z.string().catch(''),
      summary: z.string().catch('')
    })
  )
})
type PastedJob = z.infer<typeof pastedSchema>['jobs'][number]

const SHAPE =
  '{"jobs": [{"title": "", "company": "", "link": "L1", "location": "", "country": "FR", "workMode": "remote|hybrid|onsite|unknown", "contract": "internship|apprenticeship|full_time|part_time|contract|unknown", "posted": "YYYY-MM-DD", "salary": "", "summary": ""}]}'

const plainKey = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

export function pastedToJob(r: PastedJob, links: string[]): NormalizedJob | null {
  const title = r.title.trim()
  if (!title) return null
  const company = r.company.trim()
  const n = Number(r.link.match(/\d+/)?.[0] ?? 0)
  const link = links[n - 1] ?? ''
  const ats = detectAts(link)
  const search = new URLSearchParams({ q: [title, company, r.location].filter(Boolean).join(' ') })
  return finish(
    {
      sourceId: 'pasted',
      sourceJobId: link || `${plainKey(company)}|${plainKey(title)}`,
      // Without a link in the paste, a web search for the ad is the honest fallback.
      url: link || `https://www.google.com/search?${search.toString()}`,
      applyUrl: applyModeFor(ats) === 'manual' ? '' : link,
      company,
      title,
      country: countryFor(/^[a-z]{2}$/i.test(r.country) ? r.country : null, r.location, r.workMode),
      city: r.location.trim(),
      workMode: r.workMode,
      employmentType: r.contract === 'apprenticeship' ? 'unknown' : r.contract,
      postedAt: /^\d{4}-\d{2}-\d{2}$/.test(r.posted) ? isoDate(r.posted) : null,
      salaryText: r.salary.trim(),
      description: r.summary.trim()
    },
    applyModeFor(ats)
  )
}

export interface PasteResult {
  jobs: NormalizedJob[]
  /** The paste was longer than the app reads in one go. */
  truncated: boolean
}

/** Asks the model for the ads in a paste, part by part. */
export async function readPasted(
  llm: LlmClient,
  html: string,
  plain: string,
  now = new Date(),
  signal?: AbortSignal
): Promise<PasteResult> {
  const { text, links } = pastedToText(html, plain)
  const parts = splitText(text)
  const queue = parts.slice(0, MAX_CHUNKS).map((part, i) => ({ part, i }))
  const found: PastedJob[][] = []
  const worker = async (): Promise<void> => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const res = await completeJson(llm, pastedSchema, {
        system: PROMPTS.pasteImport,
        prompt: `Today is ${now.toISOString().slice(0, 10)}.\n\nCOPIED TEXT:\n${next.part}`,
        shape: SHAPE,
        signal
      })
      found[next.i] = res.jobs
    }
  }
  await Promise.all(Array.from({ length: llm.concurrency ?? 1 }, worker))
  const seen = new Set<string>()
  const jobs: NormalizedJob[] = []
  for (const r of found.flat()) {
    const job = pastedToJob(r, links)
    if (!job) continue
    // The overlap between parts and "similar jobs" boxes repeat ads.
    const keys = [
      job.sourceJobId,
      `${plainKey(job.company)}|${plainKey(job.title)}|${plainKey(job.city)}`
    ]
    if (keys.some((k) => seen.has(k))) continue
    for (const k of keys) seen.add(k)
    jobs.push(job)
  }
  return { jobs, truncated: parts.length > MAX_CHUNKS }
}
