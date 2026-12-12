import type { JobTarget } from '@shared/types'

/** Keywords to search for a target: its keywords, or its label when it has none. */
export function targetKeywords(t: JobTarget): string[] {
  return t.keywords.length > 0 ? t.keywords : [t.label]
}

/** Cheap pre-filter: does the job plausibly match the target? */
export function matchesTarget(t: JobTarget, title: string, description: string): boolean {
  const hay = `${title} ${description}`.toLowerCase()
  if (t.excludeKeywords.some((k) => k && hay.includes(k.toLowerCase()))) return false
  return targetKeywords(t).some((k) => {
    const words = k
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length > 2)
    return words.length > 0 && words.every((w) => hay.includes(w))
  })
}

/** Score without a model, from keyword overlap; used until a model is connected. */
export function heuristicScore(t: JobTarget, title: string, description: string): number {
  const ttl = title.toLowerCase()
  const hay = `${ttl} ${description.toLowerCase()}`
  const kws = targetKeywords(t)
  const inTitle = kws.filter((k) =>
    k
      .toLowerCase()
      .split(/\s+/)
      .every((w) => ttl.includes(w))
  ).length
  const inBody = kws.filter((k) =>
    k
      .toLowerCase()
      .split(/\s+/)
      .every((w) => hay.includes(w))
  ).length
  return Math.min(100, Math.round((inTitle > 0 ? 55 : 0) + (inBody / Math.max(1, kws.length)) * 40))
}

/**
 * Job title words per role family, in EN/FR/IT/DE/ES. Used to skip clearly
 * unrelated jobs before the model ranks them (ranking costs seconds per job on a
 * local model). Matching is on the job title only.
 */
const FAMILIES: Record<string, string[]> = {
  software: [
    'software',
    'developer',
    'developpeur',
    'developpeuse',
    'sviluppatore',
    'sviluppatrice',
    'entwickler',
    'desarrollador',
    'programmer',
    'programmeur',
    'programmatore',
    'programmierer',
    'full stack',
    'fullstack',
    'full-stack',
    'frontend',
    'front-end',
    'front end',
    'backend',
    'back-end',
    'back end',
    'web',
    'devops',
    'sre',
    'site reliability',
    'cloud',
    'platform engineer',
    'data engineer',
    'data scientist',
    'machine learning',
    'ml',
    'ai',
    'llm',
    'mobile',
    'ios',
    'android',
    'react',
    'node',
    'typescript',
    'javascript',
    'python',
    'java',
    'golang',
    'php',
    'ruby',
    '.net',
    'qa',
    'test automation',
    'informatiker',
    'informatique',
    'informatico',
    'ingenieur logiciel',
    'ingegnere software',
    'tech lead',

    'application engineer',
    'solutions engineer',
    'product engineer',
    'coding'
  ],
  support: [
    'support',
    'customer',
    'client',
    'helpdesk',
    'help desk',
    'service desk',
    'success',
    'care',
    'call center',
    'callcenter',
    'contact center',
    'kundendienst',
    'kundenservice',
    'kundenbetreu',
    'kundenberater',
    'service client',
    'relation client',
    'clientele',
    'assistenza',
    'servizio clienti',
    'supporto',
    'conseiller',
    'conseillere',
    'agent',
    'operatore',
    'atencion al cliente',
    'technical support',
    'it support',
    'first level',
    'second level',
    'onboarding',
    'community',
    'chat',
    'service'
  ]
}

const normalize = (s: string): string => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')

function hasTerm(text: string, term: string): boolean {
  if (term.length >= 4 || /\W/.test(term)) return text.includes(term)
  return new RegExp(`(^|[^a-z0-9])${term.replace(/\./g, '\\.')}([^a-z0-9]|$)`).test(text)
}

/**
 * Cheap pre-filter before the model: false only when the job title shares nothing
 * with the target's keywords or its role family. Unknown families keep every job.
 */
export function plausibleForTarget(t: JobTarget, title: string): boolean {
  const ttl = normalize(title)
  const words = targetKeywords(t)
    .flatMap((k) => normalize(k).split(/\s+/))
    .filter((w) => w.length > 2)
  const targetText = normalize(`${t.label} ${t.keywords.join(' ')}`)
  const families = Object.entries(FAMILIES)
    .filter(
      ([name, terms]) => targetText.includes(name) || terms.some((x) => hasTerm(targetText, x))
    )
    .map(([, terms]) => terms)
  if (families.length === 0) return true
  const specific = words.filter(
    (w) => !['engineer', 'manager', 'specialist', 'assistant'].includes(w)
  )
  if (specific.some((w) => hasTerm(ttl, w))) return true
  return families.some((terms) => terms.some((x) => hasTerm(ttl, x)))
}
