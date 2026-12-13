import { REGIONS } from './countries'
import type { SourceInfo } from './types'

/** How the Sources page groups sources, in display order. */
export const SOURCE_SECTIONS = [
  'remote',
  'europe',
  'americas',
  'other',
  'niche',
  'internships',
  'companies',
  'user'
] as const
export type SourceSection = (typeof SOURCE_SECTIONS)[number]

const REGION_OF = new Map(REGIONS.flatMap((r) => r.countries.map((c) => [c, r.id] as const)))

/** Picks the one section a source is listed under on the Sources page. */
export function sourceSection(s: Pick<SourceInfo, 'kind' | 'regions' | 'tags'>): SourceSection {
  if (s.kind === 'user') return 'user'
  if (s.kind === 'ats') return 'companies'
  if (s.tags?.some((t) => t === 'internships' || t === 'graduates')) return 'internships'
  if (s.kind === 'remote_feed') return 'remote'
  if (s.regions === 'global') return 'niche'
  const first = s.regions.find((c) => c !== 'REMOTE')
  const region = first ? REGION_OF.get(first) : 'remote'
  if (region === 'remote') return 'remote'
  if (region === 'europe') return 'europe'
  if (region === 'north_america' || region === 'latam') return 'americas'
  return 'other'
}

/** True when a source can return jobs for the country (global sources always can). */
export function sourceCovers(s: Pick<SourceInfo, 'regions'>, country: string): boolean {
  return s.regions === 'global' || s.regions.includes(country) || s.regions.includes('REMOTE')
}
