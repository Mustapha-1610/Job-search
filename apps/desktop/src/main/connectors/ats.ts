import type { ApplyMode, AtsType } from '@shared/types'

const PATTERNS: [AtsType, RegExp][] = [
  [
    'greenhouse',
    /(^|\.)greenhouse\.io\/|boards\.greenhouse\.io|job-boards(\.eu)?\.greenhouse\.io|[?&]gh_jid=/i
  ],
  ['lever', /jobs(\.eu)?\.lever\.co\//i],
  ['ashby', /jobs\.ashbyhq\.com\//i],
  ['smartrecruiters', /jobs\.smartrecruiters\.com\/|smartrecruiters\.com\//i],
  ['workable', /apply\.workable\.com\/|\.workable\.com\/j\//i],
  ['recruitee', /\.recruitee\.com\//i],
  ['personio', /\.jobs\.personio\.(de|com)\//i],
  ['teamtailor', /\.teamtailor\.com\//i],
  ['workday', /\.myworkdayjobs\.com\//i],
  ['linkedin', /linkedin\.com\//i],
  ['indeed', /indeed\.[a-z.]+\//i]
]

export function detectAts(url: string): AtsType {
  for (const [type, re] of PATTERNS) if (re.test(url)) return type
  return 'unknown'
}

/**
 * Honest capability labels (rule 11): Auto only where we have a tested form
 * filler; Assisted where we can open and prefill; Manual where terms forbid automation.
 */
export function applyModeFor(ats: AtsType): ApplyMode {
  switch (ats) {
    case 'greenhouse':
    case 'lever':
      return 'auto'
    case 'ashby':
    case 'smartrecruiters':
    case 'workable':
    case 'recruitee':
    case 'personio':
    case 'teamtailor':
    case 'workday':
      return 'assisted'
    default:
      return 'manual'
  }
}

/** Extracts the board slug from a careers URL, for learning new company boards. */
export function boardFromUrl(url: string): { ats: AtsType; slug: string } | null {
  const tests: [AtsType, RegExp][] = [
    ['greenhouse', /greenhouse\.io\/(?:embed\/job_board\?for=)?([a-z0-9_-]+)/i],
    ['lever', /lever\.co\/([a-z0-9_.-]+)/i],
    ['ashby', /ashbyhq\.com\/([a-z0-9_.%-]+)/i],
    ['smartrecruiters', /smartrecruiters\.com\/([a-z0-9_-]+)/i],
    ['workable', /apply\.workable\.com\/([a-z0-9_-]+)/i],
    ['recruitee', /\/\/([a-z0-9-]+)\.recruitee\.com/i]
  ]
  for (const [ats, re] of tests) {
    const m = url.match(re)
    if (m && !['v1', 'api', 'embed', 'jobs', 'j'].includes(m[1]!.toLowerCase()))
      return { ats, slug: m[1]! }
  }
  return null
}
