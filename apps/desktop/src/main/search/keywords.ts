import type { JobTarget } from '@shared/types'
import { findTitle } from '@shared/jobTitles'

/**
 * Keywords to search for a target: its own keywords (or its label), plus the
 * words job sites use for it when the label is a standard title.
 */
export function targetKeywords(t: JobTarget): string[] {
  const own = t.keywords.length > 0 ? t.keywords : [t.label]
  // The label and any keyword that is itself a standard title ("Backend developer"
  // added from the related titles) bring the words sites use for them.
  const terms = [t.label, ...t.keywords].flatMap((k) => findTitle(k)?.terms ?? [])
  const seen = new Set<string>()
  return [...own, ...terms].filter((k) => {
    const key = k.trim().toLowerCase()
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  })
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

export const KEYWORD_SCORE_CAP = 60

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
  // Capped at 60 (grade C): a keyword match alone never outranks a model's B or A.
  return Math.min(
    KEYWORD_SCORE_CAP,
    Math.round((inTitle > 0 ? 55 : 0) + (inBody / Math.max(1, kws.length)) * 40)
  )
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
    'coding',
    'developpement web',
    'developpement logiciel',
    'developpement informatique',
    'developpement full',
    'developpement front',
    'developpement back',
    'developpement d',
    'web development',
    'app development',
    'sviluppo software',
    'sviluppo web',
    'softwareentwicklung',
    'webentwicklung',
    'programming'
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

/** Local-language search words per role family, for public job boards that search ad text. */
const LOCAL_WORDS: Record<string, Record<string, string[]>> = {
  software: {
    it: ['sviluppatore', 'programmatore'],
    fr: ['développeur', 'ingénieur logiciel'],
    de: ['Softwareentwickler', 'Entwickler'],
    es: ['desarrollador'],
    pt: ['desenvolvedor'],
    nl: ['ontwikkelaar'],
    sv: ['utvecklare']
  },
  support: {
    it: ['assistenza clienti', 'customer care'],
    fr: ['service client', 'conseiller clientèle'],
    de: ['Kundenservice', 'Kundenbetreuer'],
    es: ['atención al cliente'],
    pt: ['apoio ao cliente'],
    nl: ['klantenservice'],
    sv: ['kundtjänst']
  }
}

const COUNTRY_LANG: Record<string, string> = {
  IT: 'it',
  FR: 'fr',
  BE: 'fr',
  LU: 'fr',
  CH: 'de',
  DE: 'de',
  AT: 'de',
  ES: 'es',
  PT: 'pt',
  NL: 'nl',
  SE: 'sv'
}

/**
 * The user's keywords plus local-language words for the role families they
 * match, for the given countries ("software engineer" + IT adds "sviluppatore").
 */
export function withLocalKeywords(keywords: string[], countries: string[]): string[] {
  const text = normalize(keywords.join(' '))
  const families = Object.entries(FAMILIES)
    .filter(([name, terms]) => text.includes(name) || terms.some((x) => hasTerm(text, x)))
    .map(([name]) => name)
  const langs = [...new Set(countries.map((c) => COUNTRY_LANG[c]).filter(Boolean))] as string[]
  const extra = families.flatMap((f) =>
    langs.flatMap((l) => LOCAL_WORDS[f]?.[l]?.slice(0, 1) ?? [])
  )
  return [...new Set([...keywords, ...extra])]
}

/** Only the local-language words withLocalKeywords would add to these keywords. */
export function localExtras(keywords: string[], countries: string[]): string[] {
  const lower = keywords.map((k) => k.toLowerCase())
  return withLocalKeywords(keywords, countries).filter((k) => !lower.includes(k.toLowerCase()))
}

/** Internship phrases per role family and language, most common first. */
const INTERN_PHRASES: Record<string, Record<string, string[]>> = {
  software: {
    en: ['software engineer intern', 'software development internship', 'developer intern'],
    fr: ['stage développeur', 'stage développement web', 'stage ingénieur logiciel'],
    it: ['tirocinio sviluppatore', 'stage sviluppatore'],
    de: ['Praktikum Softwareentwicklung', 'Werkstudent Softwareentwicklung'],
    es: ['prácticas desarrollador'],
    nl: ['stage software developer'],
    pt: ['estágio desenvolvedor']
  },
  support: {
    en: ['customer support intern', 'customer success internship'],
    fr: ['stage service client', 'stage customer success'],
    it: ['stage assistenza clienti'],
    de: ['Praktikum Kundenservice'],
    es: ['prácticas atención al cliente'],
    nl: ['stage customer support'],
    pt: ['estágio apoio ao cliente']
  }
}

/** Extra words that show up in internship ads instead of the job title. */
const INTERN_KEYWORDS: Record<string, string[]> = {
  software: [
    'software engineering',
    'software development',
    'web development',
    'développement web',
    'développement logiciel',
    'développement informatique',
    'sviluppo software',
    'softwareentwicklung'
  ]
}

const familyOf = (t: JobTarget): string | undefined => {
  const std = findTitle(t.label)?.family
  if (std && INTERN_PHRASES[std]) return std
  const text = normalize(`${t.label} ${t.keywords.join(' ')}`)
  return Object.keys(INTERN_PHRASES).find((f) => FAMILIES[f]?.some((x) => hasTerm(text, x)))
}

/** Languages to search in for the chosen countries: English always, then local ones. */
export function searchLanguages(countries: string[], spoken: string[] = []): string[] {
  const local = countries.map((c) => COUNTRY_LANG[c]).filter((l): l is string => !!l)
  // Canada and Switzerland also post in French.
  if (countries.some((c) => c === 'CH' || c === 'CA')) local.push('fr')
  if (countries.includes('REMOTE')) local.push(...spoken)
  const all = [...new Set(['en', ...local])]
  return spoken.length > 0 ? all.filter((l) => spoken.includes(l)) : all
}

/** Internship search phrases for a target, one language after the other. */
export function internPhrases(t: JobTarget, languages: string[]): { lang: string; term: string }[] {
  const family = familyOf(t)
  const std = findTitle(t.label)
  const lists = languages.map((lang) => {
    const known = family ? (INTERN_PHRASES[family]?.[lang] ?? []) : []
    if (known.length > 0) return known.map((term) => ({ lang, term }))
    const name = std?.names[lang as 'en' | 'fr' | 'it'] ?? t.label
    const term =
      { fr: `stage ${name}`, it: `stage ${name}`, de: `Praktikum ${name}` }[lang] ??
      `${name} intern`
    return [{ lang, term }]
  })
  const out: { lang: string; term: string }[] = []
  for (let i = 0; i < 3; i++) for (const l of lists) if (l[i]) out.push(l[i]!)
  return out
}

/** Words that also count as a match for a target when only internships are wanted. */
export function internKeywords(t: JobTarget): string[] {
  return INTERN_KEYWORDS[familyOf(t) ?? ''] ?? []
}
