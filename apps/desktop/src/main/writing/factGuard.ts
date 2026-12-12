/**
 * Fact guard (CLAUDE.md §7.5): generated text may only contain numbers,
 * years, tools and skills that appear in the allowed sources.
 */

export interface FactViolation {
  kind: 'number' | 'term'
  value: string
}

/** Known tools/skills. A term in this list must appear in the sources to be used. */
const TERMS = [
  'javascript',
  'typescript',
  'python',
  'java',
  'kotlin',
  'swift',
  'go',
  'golang',
  'rust',
  'c#',
  'c++',
  'php',
  'ruby',
  'scala',
  'elixir',
  'dart',
  'flutter',
  'react',
  'react native',
  'next.js',
  'nextjs',
  'vue',
  'vue.js',
  'nuxt',
  'angular',
  'svelte',
  'node.js',
  'nodejs',
  'nest.js',
  'nestjs',
  'express',
  'django',
  'flask',
  'fastapi',
  'spring',
  'spring boot',
  '.net',
  'laravel',
  'rails',
  'graphql',
  'rest',
  'grpc',
  'sql',
  'postgresql',
  'postgres',
  'mysql',
  'mariadb',
  'sqlite',
  'mongodb',
  'redis',
  'elasticsearch',
  'kafka',
  'rabbitmq',
  'supabase',
  'firebase',
  'prisma',
  'docker',
  'kubernetes',
  'k8s',
  'terraform',
  'ansible',
  'aws',
  'azure',
  'gcp',
  'google cloud',
  'linux',
  'git',
  'github actions',
  'gitlab',
  'jenkins',
  'ci/cd',
  'jest',
  'cypress',
  'playwright',
  'selenium',
  'figma',
  'tailwind',
  'sass',
  'webpack',
  'vite',
  'stripe',
  'openai',
  'gemini',
  'llm',
  'machine learning',
  'pytorch',
  'tensorflow',
  'pandas',
  'spark',
  'hadoop',
  'snowflake',
  'dbt',
  'airflow',
  'tableau',
  'power bi',
  'excel',
  'salesforce',
  'zendesk',
  'freshdesk',
  'intercom',
  'hubspot',
  'jira',
  'confluence',
  'servicenow',
  'sap',
  'scrum',
  'agile',
  'kanban',
  'microservices',
  'serverless',
  'websocket',
  'websockets',
  'oauth',
  'html',
  'css',
  'artificial intelligence',
  'generative ai',
  'genai',
  'chatgpt',
  'copilot',
  'github copilot',
  'prompt engineering'
]

const norm = (s: string): string => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')

/** Numbers as written (40, 40%, 19/20, 2024, 1,500). Single digits 1-9 are ignored as ordinary words. */
export function numbersIn(text: string): string[] {
  return (text.match(/\d+(?:[.,]\d+)*(?:\s?%|\/\d+)?/g) ?? [])
    .map((n) => n.replace(/\s/g, ''))
    .filter((n) => !/^\d$/.test(n))
}

function numberCore(n: string): string {
  return n
    .replace(/[.,](?=\d{3}\b)/g, '')
    .replace(/,/g, '.')
    .replace(/%$/, '')
}

function termsIn(text: string): string[] {
  const t = ` ${norm(text)} `
  return TERMS.filter((term) => {
    const esc = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`(^|[^a-z0-9+#.])${esc}(?=$|[^a-z0-9+#])`).test(t)
  })
}

export function checkFacts(output: string, allowedSources: string[]): FactViolation[] {
  const allowed = allowedSources.join('\n')
  const allowedNums = new Set(numbersIn(allowed).map(numberCore))
  const allowedTerms = new Set(termsIn(allowed))
  const violations: FactViolation[] = []
  for (const n of new Set(numbersIn(output))) {
    if (!allowedNums.has(numberCore(n))) violations.push({ kind: 'number', value: n })
  }
  // "AI"/"IA" is checked case-sensitively: "ai" is a common French and Italian word.
  const aiStrict = /(^|[^A-Za-z])(AI|IA)(?=$|[^A-Za-z])/
  const aiInSources =
    aiStrict.test(allowed) ||
    /artificial intelligence|intelligence artificielle|intelligenza artificiale|machine learning|\bllms?\b|openai|gemini|chatgpt|claude|gpt-?\d/i.test(
      allowed
    )
  if (aiStrict.test(output) && !aiInSources) {
    violations.push({ kind: 'term', value: 'AI' })
  }
  for (const term of termsIn(output)) {
    // Aliases: next.js/nextjs, node.js/nodejs, postgres/postgresql.
    const aliases = [
      term,
      term.replace('.js', 'js'),
      term.replace('js', '.js'),
      term === 'postgres' ? 'postgresql' : term
    ]
    if (!aliases.some((a) => allowedTerms.has(a))) violations.push({ kind: 'term', value: term })
  }
  return violations
}

/** Words a rewritten CV bullet may use even if the CV doesn't: plain verbs and glue words (EN/FR/IT). */
const REWORD_OK = new Set(
  `built build building developed develop created create designed design implemented implement
  delivered deliver improved improve reduced reduce increased increase led lead managed manage
  shipped ship worked work using used use with across within through into over from that which while
  their this these those for and the per more less than also both each several multiple various
  including such end-to-end endtoend owned owning maintained maintain supported support handled
  handle resolved resolve wrote write migrated migrate optimized optimised optimize optimise
  automated automate integrated integrate launched launch contributed contribute collaborated
  collaborate coordinated coordinate drove drive ensured ensure enabling enabled enable cutting
  feature features system systems service services application applications project projects team
  teams users customers clients platform product products performance quality time
  avec pour dans sur des les une par plus leur leurs ainsi afin entre
  con per nel nella dei delle degli una piu loro anche tramite`.split(/\s+/)
)

const stem = (w: string): string => w.slice(0, 6)

/**
 * Content words in a rewritten CV line that appear nowhere in the sources, such as
 * "AI-assisted" or "mentoring" added by the model. Used on CV rewrites in the CV's
 * own language; a few new words are normal rewording, so callers allow a small number.
 */
export function novelWords(text: string, sources: string[]): string[] {
  const words = (s: string): string[] => norm(s).match(/[a-z][a-z'-]{3,}/g) ?? []
  const known = new Set(
    sources.flatMap(words).flatMap((w) => [w, stem(w), ...w.split('-').map(stem)])
  )
  const out = new Set<string>()
  for (const w of words(text)) {
    if (REWORD_OK.has(w) || known.has(w) || known.has(stem(w))) continue
    if (
      w.includes('-') &&
      w.split('-').every((p) => p.length < 4 || known.has(stem(p)) || REWORD_OK.has(p))
    )
      continue
    out.add(w)
  }
  return [...out]
}

const FIRST_PERSON =
  /(^|[^a-z])(i|i'm|i've|my|me|je|j'|mon|ma|mes|moi|io|ho|mio|mia|miei|mie|ich|mein|meine|mir|mich|yo|mi|mis)(?=$|[^a-z])/i
const SECOND_PERSON =
  /(^|[^a-z])(you|your|yours|vous|votre|vos|voi|vostro|vostra|vostri|lei|sie|ihr|ihre|ihrem|ihren|euer|usted|su|sus)(?=$|[^a-z])/i

/**
 * Letter-only relaxation: a tool named in the job ad may be mentioned when the
 * sentence talks about the company ("your team uses Java"), but never in a
 * sentence where the applicant claims it ("I built ... with Java").
 */
export function checkLetterFacts(
  letter: string,
  allowedSources: string[],
  adText: string
): FactViolation[] {
  const adTerms = new Set(termsIn(adText))
  const sentences = letter.split(/(?<=[.!?])\s+|\n+/)
  return checkFacts(letter, allowedSources).filter((v) => {
    if (v.kind !== 'term' || !adTerms.has(v.value)) return true
    const esc = v.value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(`(^|[^a-z0-9+#.])${esc}(?=$|[^a-z0-9+#])`)
    return sentences
      .filter((s) => re.test(norm(s)))
      .some((s) => FIRST_PERSON.test(norm(s)) && !SECOND_PERSON.test(norm(s)))
  })
}
