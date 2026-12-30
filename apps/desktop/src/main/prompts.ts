// Prompt templates live in /prompts as Markdown and are bundled at build time.
import analyzeJob from '../../prompts/analyze-job.md?raw'
import coverLetter from '../../prompts/cover-letter.md?raw'
import cvReview from '../../prompts/cv-review.md?raw'
import formAnswer from '../../prompts/form-answer.md?raw'
import humanizerSkill from '../../prompts/humanizer/SKILL.md?raw'
import humanizerCard from '../../prompts/humanizer/rule-card.md?raw'
import parseCv from '../../prompts/parse-cv.md?raw'
import rank from '../../prompts/rank.md?raw'
import pasteImport from '../../prompts/paste-import.md?raw'
import webSearch from '../../prompts/web-search.md?raw'
import tailorCv from '../../prompts/tailor-cv.md?raw'

/** Bump when a prompt changes in a way that should invalidate cached scores. */
export const RANK_PROMPT_VERSION = 'rank-v2'
/** Scores computed from keywords when no model is connected. */
export const KEYWORD_SCORE_VERSION = 'keywords-v1'

export const PROMPTS = {
  analyzeJob,
  coverLetter,
  cvReview,
  formAnswer,
  humanizerSkill,
  humanizerCard,
  parseCv,
  rank,
  tailorCv,
  webSearch,
  pasteImport
}

export function fill(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, k: string) => vars[k] ?? '')
}

/** Humanizer guidance sized for the model: full skill for large, rule card for small. */
export function humanizerGuide(tier: 'small' | 'large'): string {
  if (tier === 'large') {
    return `Apply this writing guide in embedded mode (return only the final text):\n\n${humanizerSkill.replace(/^---[\s\S]*?---/, '')}`
  }
  return humanizerCard
}
