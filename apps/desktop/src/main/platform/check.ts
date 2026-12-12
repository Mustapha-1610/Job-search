import * as cheerio from 'cheerio'
import type { PlatformCheckResult } from '@shared/types'
import { applyModeFor, boardFromUrl, detectAts } from '../connectors/ats'

/** Platforms whose terms forbid automated search/apply: Manual only, with the reason key. */
const BLOCKED: [RegExp, string, string][] = [
  [/(^|\.)linkedin\.com$/, 'LinkedIn', 'platform.reason.linkedin'],
  [/(^|\.)indeed\.[a-z.]+$/, 'Indeed', 'platform.reason.indeed'],
  [/(^|\.)glassdoor\.[a-z.]+$/, 'Glassdoor', 'platform.reason.tos'],
  [/(^|\.)bayt\.com$/, 'Bayt', 'platform.reason.tos'],
  [/(^|\.)gulftalent\.com$/, 'GulfTalent', 'platform.reason.tos'],
  [/(^|\.)naukrigulf\.com$/, 'Naukrigulf', 'platform.reason.tos'],
  [/(^|\.)tanitjobs\.com$/, 'Tanitjobs', 'platform.reason.tos'],
  [/(^|\.)keejob\.com$/, 'Keejob', 'platform.reason.tos'],
  [/(^|\.)monster\.[a-z.]+$/, 'Monster', 'platform.reason.tos'],
  [/(^|\.)stepstone\.[a-z.]+$/, 'StepStone', 'platform.reason.tos'],
  [/(^|\.)welcometothejungle\.com$/, 'Welcome to the Jungle', 'platform.reason.tos'],
  [/(^|\.)infojobs\.[a-z.]+$/, 'InfoJobs', 'platform.reason.tos']
]

const BUILT_IN: [RegExp, string, string][] = [
  [/(^|\.)europa\.eu$/, 'EURES', 'eures'],
  [/(^|\.)arbeitsagentur\.de$/, 'Bundesagentur für Arbeit', 'ba'],
  [/(^|\.)(arbetsformedlingen|jobtechdev)\.se$/, 'Arbetsförmedlingen', 'jobtech'],
  [/(^|\.)remotive\.com$/, 'Remotive', 'remotive'],
  [/(^|\.)himalayas\.app$/, 'Himalayas', 'himalayas'],
  [/(^|\.)jobicy\.com$/, 'Jobicy', 'jobicy'],
  [/(^|\.)remoteok\.com$/, 'Remote OK', 'remoteok']
]

export function parseRobots(txt: string, path: string): boolean {
  // Returns true when user-agent * may fetch `path`.
  let applies = false
  let allowed = true
  let best = -1
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim()
    const [k, ...rest] = line.split(':')
    const key = k?.trim().toLowerCase()
    const val = rest.join(':').trim()
    if (key === 'user-agent') applies = val === '*'
    else if (
      applies &&
      (key === 'disallow' || key === 'allow') &&
      val &&
      path.startsWith(val) &&
      val.length > best
    ) {
      best = val.length
      allowed = key === 'allow'
    }
  }
  return allowed
}

export function findJsonLdJobs(html: string): unknown[] {
  const $ = cheerio.load(html)
  const out: unknown[] = []
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const data = JSON.parse($(el).text()) as unknown
      const items = Array.isArray(data)
        ? data
        : [data, ...((data as { '@graph'?: unknown[] })['@graph'] ?? [])]
      for (const it of items)
        if ((it as { '@type'?: string })?.['@type'] === 'JobPosting') out.push(it)
    } catch {
      // ignore broken JSON-LD
    }
  })
  return out
}

export async function checkPlatform(
  input: string,
  fetchText: (url: string) => Promise<string>
): Promise<PlatformCheckResult> {
  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`)
  } catch {
    return {
      url: input,
      name: input,
      verdict: 'not_supported',
      reasonKey: 'platform.reason.badUrl',
      detail: '',
      canAdd: false,
      atsType: 'unknown'
    }
  }
  const host = url.hostname.toLowerCase()
  const base = { url: url.toString(), name: host.replace(/^www\./, '') }

  const builtIn = BUILT_IN.find(([re]) => re.test(host))
  if (builtIn)
    return {
      ...base,
      name: builtIn[1],
      verdict: 'search_only',
      reasonKey: 'platform.reason.builtIn',
      detail: builtIn[2],
      canAdd: false,
      atsType: 'unknown'
    }

  const blocked = BLOCKED.find(([re]) => re.test(host))
  if (blocked)
    return {
      ...base,
      name: blocked[1],
      verdict: 'manual_only',
      reasonKey: blocked[2],
      detail: '',
      canAdd: false,
      atsType: detectAts(url.toString())
    }

  const ats = detectAts(url.toString())
  if (ats !== 'unknown' && ats !== 'linkedin' && ats !== 'indeed') {
    const board = boardFromUrl(url.toString())
    const searchable =
      !!board &&
      ['greenhouse', 'lever', 'ashby', 'smartrecruiters', 'workable', 'recruitee'].includes(
        board.ats
      )
    return {
      ...base,
      name: board?.slug ?? base.name,
      verdict: searchable ? 'search_and_apply' : 'search_only',
      reasonKey:
        applyModeFor(ats) === 'auto' ? 'platform.reason.atsAuto' : 'platform.reason.atsAssisted',
      detail: ats,
      canAdd: searchable,
      atsType: ats
    }
  }

  try {
    const robots = await fetchText(`${url.origin}/robots.txt`).catch(() => '')
    if (robots && !parseRobots(robots, url.pathname || '/')) {
      return {
        ...base,
        verdict: 'manual_only',
        reasonKey: 'platform.reason.robots',
        detail: '',
        canAdd: false,
        atsType: 'unknown'
      }
    }
    const html = await fetchText(url.toString())
    const jobs = findJsonLdJobs(html)
    const $ = cheerio.load(html)
    const rss = $('link[type="application/rss+xml"], link[type="application/atom+xml"]').attr(
      'href'
    )
    const embedded = html.match(
      /(boards\.greenhouse\.io|jobs\.lever\.co|jobs\.ashbyhq\.com|apply\.workable\.com|jobs\.smartrecruiters\.com)\/[a-z0-9_.-]+/i
    )
    if (embedded) {
      const board = boardFromUrl(`https://${embedded[0]}`)
      if (board) {
        return {
          ...base,
          name: board.slug,
          verdict: 'search_and_apply',
          reasonKey: 'platform.reason.embeddedAts',
          detail: `${board.ats}:${board.slug}`,
          canAdd: true,
          atsType: board.ats
        }
      }
    }
    if (jobs.length > 0)
      return {
        ...base,
        verdict: 'search_only',
        reasonKey: 'platform.reason.jsonLd',
        detail: String(jobs.length),
        canAdd: true,
        atsType: 'unknown'
      }
    if (rss)
      return {
        ...base,
        verdict: 'search_only',
        reasonKey: 'platform.reason.rss',
        detail: new URL(rss, url).toString(),
        canAdd: true,
        atsType: 'unknown'
      }
    return {
      ...base,
      verdict: 'not_supported',
      reasonKey: 'platform.reason.noData',
      detail: '',
      canAdd: false,
      atsType: 'unknown'
    }
  } catch (err) {
    return {
      ...base,
      verdict: 'not_supported',
      reasonKey: 'platform.reason.unreachable',
      detail: err instanceof Error ? err.message : String(err),
      canAdd: false,
      atsType: 'unknown'
    }
  }
}
