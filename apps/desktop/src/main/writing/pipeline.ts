import type {
  AppSettings,
  Application,
  CheckResult,
  Cv,
  CvContent,
  Job,
  JobTarget,
  Profile
} from '@shared/types'
import type { LlmClient } from '../ai/client'
import {
  analyzeJob,
  answerQuestion,
  proposeCvEdits,
  writeLetter,
  type JobAnalysis
} from '../ai/tasks'
import { applyLatexEdits, contentToText, parseLatexCv, type CvEdit } from '../cv/latex'
import { canWorkIn } from '../search/eligibility'
import { checkFacts, checkLetterFacts, novelWords } from './factGuard'
import { autoFix, lintText } from './humanizer'

export const SUPPORTED_LETTER_LANGS = ['en', 'fr', 'it']

/** Applies edits to a CV that has no LaTeX source (PDF/DOCX imports). */
export function applyContentEdits(content: CvContent, edits: CvEdit[]): CvContent {
  const next: CvContent = structuredClone(content)
  const rewrite = new Map(
    edits
      .filter((e) => e.op === 'rewrite')
      .map((e) => [(e as { id: string }).id, (e as { text: string }).text])
  )
  const drop = new Set(edits.filter((e) => e.op === 'drop').map((e) => (e as { id: string }).id))
  for (const s of next.sections) {
    for (const e of s.entries) {
      e.bullets = e.bullets
        .filter((b) => !drop.has(b.id))
        .map((b) => ({ ...b, text: rewrite.get(b.id) ?? b.text }))
      for (const r of edits) {
        if (r.op !== 'reorder') continue
        const picked = r.ids
          .map((id) => e.bullets.find((b) => b.id === id))
          .filter((b): b is NonNullable<typeof b> => !!b)
        if (picked.length === r.ids.length)
          e.bullets = [...picked, ...e.bullets.filter((b) => !r.ids.includes(b.id))]
      }
    }
    s.lines = s.lines.map((l) => ({ ...l, text: rewrite.get(l.id) ?? l.text }))
  }
  return next
}

/** Locked fields: headings (titles, employers, degrees) and dates must be unchanged. */
export function lockedFieldsUnchanged(base: CvContent, tailored: CvContent): boolean {
  const sig = (c: CvContent): string =>
    c.sections
      .map((s) => `${s.title}|${s.entries.map((e) => `${e.heading}|${e.dates}`).join('/')}`)
      .join('#')
  return sig(base) === sig(tailored) && base.name === tailored.name
}

export function profileText(p: Profile): string {
  return [
    p.firstName,
    p.lastName,
    p.email,
    p.phone,
    p.city,
    p.country,
    p.nationality,
    p.startDate,
    p.noticePeriod,
    p.salaryExpectation,
    ...p.languages.map((l) => `${l.language} ${l.level}`)
  ].join(' ')
}

export interface PreparedApplication {
  analysis: JobAnalysis
  tailoredContent: CvContent
  tailoredSource: string
  coverLetter: string
  letterLanguage: string
  formAnswers: Application['formAnswers']
  checks: CheckResult[]
  lintHints: string[]
}

function workRightsNote(profile: Profile, job: Job): string {
  if (job.workMode === 'remote' || !job.country || job.country === 'REMOTE') return ''
  const rule = canWorkIn(profile, job.country)
  if (rule === 'student_part_time')
    return 'Mention that the candidate is available part-time alongside studies.'
  return ''
}

/**
 * The writing pipeline (CLAUDE.md §7.1): read the job, tailor the CV with
 * small edits, write the letter, humanize, and run the automatic checks.
 */
export async function prepareApplication(
  llm: LlmClient,
  input: { job: Job; cv: Cv; target: JobTarget | null; profile: Profile; settings: AppSettings }
): Promise<PreparedApplication> {
  const { job, profile, settings } = input
  // Re-parse LaTeX so the base matches the tailored CV even if the stored map came from an older parser.
  const cv =
    input.cv.format === 'latex'
      ? { ...input.cv, content: parseLatexCv(input.cv.source).content }
      : input.cv
  const lintHints: string[] = []
  const analysis = await analyzeJob(llm, job)
  const letterLanguage = SUPPORTED_LETTER_LANGS.includes(analysis.adLanguage)
    ? analysis.adLanguage
    : 'en'
  const cvText = contentToText(cv.content)
  const sources = [cvText, profileText(profile)]

  // 1) Tailor: keep only edits that pass the fact guard; humanize their text.
  const proposed = await proposeCvEdits(llm, {
    cv: cv.content,
    job,
    analysis,
    language: cv.language
  })
  const edits: CvEdit[] = []
  for (const e of proposed) {
    if (e.op !== 'rewrite') {
      edits.push(e)
      continue
    }
    const text = autoFix(e.text)
    const violations = checkFacts(text, sources)
    if (violations.length > 0) {
      lintHints.push(`Skipped a CV edit that added ${violations.map((v) => v.value).join(', ')}`)
      continue
    }
    // Soft claims: a rewrite may reword, but not bring in several ideas the CV never mentions.
    const novel = novelWords(text, sources)
    if (novel.length > 2) {
      lintHints.push(`Skipped a CV edit with words not in the CV: ${novel.join(', ')}`)
      continue
    }
    for (const f of lintText(text, cv.language)) lintHints.push(`CV: ${f.message}`)
    edits.push({ ...e, text })
  }
  const drops = edits.filter((e) => e.op === 'drop')
  const safeEdits =
    drops.length > 2 ? edits.filter((e) => e.op !== 'drop' || drops.slice(0, 2).includes(e)) : edits
  let tailoredSource = ''
  let tailoredContent: CvContent
  if (cv.format === 'latex') {
    tailoredSource = applyLatexEdits(cv.source, safeEdits)
    tailoredContent = parseLatexCv(tailoredSource).content
  } else {
    tailoredContent = applyContentEdits(cv.content, safeEdits)
  }

  // 2) Letter, with up to two humanizer/fact repair rounds.
  const letterSources = [...sources, `${job.title} ${job.company} ${job.city}`]
  const base = {
    cv: tailoredContent,
    job,
    analysis,
    profile,
    language: letterLanguage,
    tone: settings.letterTone,
    length: settings.letterLength,
    workRightsNote: workRightsNote(profile, job)
  }
  let letter = autoFix(await writeLetter(llm, base))
  const [minWords, maxWords] = LETTER_WORDS[settings.letterLength]
  for (let round = 0; round < 2; round++) {
    const flags = lintText(letter, letterLanguage)
    const facts = checkLetterFacts(letter, letterSources, job.description)
    const words = letter.split(/\s+/).filter(Boolean).length
    const badLength = words < minWords || words > maxWords
    if (flags.length === 0 && facts.length === 0 && !badLength) break
    const fixHints = [
      ...flags.map((f) => `${f.message} ("${f.match}")`),
      ...facts.map((f) => `Remove "${f.value}": it is not in the CV`),
      ...(badLength
        ? [
            `The letter has ${words} words; make it ${minWords + 20}-${maxWords - 40} words using only facts from the CV and the ad`
          ]
        : [])
    ]
    letter = autoFix(await writeLetter(llm, { ...base, previous: letter, fixHints }))
  }

  // 3) Screening questions.
  const formAnswers: Application['formAnswers'] = []
  for (const question of analysis.screeningQuestions.slice(0, 6)) {
    const saved = profile.savedAnswers.find(
      (a) => a.question.trim().toLowerCase() === question.trim().toLowerCase()
    )
    if (saved) {
      formAnswers.push({ question, answer: saved.answer })
      continue
    }
    const a = await answerQuestion(llm, {
      question,
      profile,
      cv: cv.content,
      language: letterLanguage
    })
    formAnswers.push({ question, answer: a.answer })
    if (a.needsUser) lintHints.push(`Needs your answer: ${question}`)
  }

  const checks = runChecks({
    base: cv.content,
    tailored: tailoredContent,
    letter,
    letterLanguage,
    job,
    sources,
    letterSources,
    length: settings.letterLength
  })
  for (const f of lintText(letter, letterLanguage))
    lintHints.push(`Letter: ${f.message} ("${f.match}")`)
  return {
    analysis,
    tailoredContent,
    tailoredSource,
    coverLetter: letter,
    letterLanguage,
    formAnswers,
    checks,
    lintHints
  }
}

/** Allowed letter length in words, per length setting. */
const LETTER_WORDS = { short: [120, 260], standard: [160, 360] } as const

export function runChecks(i: {
  base: CvContent
  tailored: CvContent
  letter: string
  letterLanguage: string
  job: Job
  sources: string[]
  letterSources: string[]
  length: 'short' | 'standard'
}): CheckResult[] {
  const checks: CheckResult[] = []
  const cvFacts = checkFacts(contentToText(i.tailored), i.sources)
  checks.push({
    id: 'cvFacts',
    ok: cvFacts.length === 0,
    message: cvFacts.map((v) => v.value).join(', ')
  })
  checks.push({ id: 'locked', ok: lockedFieldsUnchanged(i.base, i.tailored), message: '' })
  const letterFacts = checkLetterFacts(i.letter, i.letterSources, i.job.description)
  checks.push({
    id: 'letterFacts',
    ok: letterFacts.length === 0,
    message: letterFacts.map((v) => v.value).join(', ')
  })
  const words = i.letter.split(/\s+/).filter(Boolean).length
  const [min, max] = LETTER_WORDS[i.length]
  checks.push({ id: 'letterLength', ok: words >= min && words <= max, message: String(words) })
  checks.push({
    id: 'placeholders',
    ok: !/\[[^\]]{2,30}\]|\{\{|<[A-Z ]+>|XXX/.test(i.letter),
    message: ''
  })
  const company = i.job.company.trim()
  checks.push({
    id: 'company',
    ok: !company || i.letter.toLowerCase().includes(company.toLowerCase().split(/\s+/)[0]!),
    message: company
  })
  const strong = lintText(i.letter, i.letterLanguage).filter((f) =>
    ['contrast', 'markdown', 'ai-word'].includes(f.rule)
  )
  checks.push({
    id: 'humanizer',
    ok: strong.length <= 1,
    message: strong.map((f) => f.match).join(', ')
  })
  return checks
}
