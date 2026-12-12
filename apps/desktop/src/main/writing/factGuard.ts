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
  'css'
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
