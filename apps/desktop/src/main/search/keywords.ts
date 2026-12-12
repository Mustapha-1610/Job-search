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
