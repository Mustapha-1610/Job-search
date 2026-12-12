import { guessCountry } from '@shared/countries'
import type { CanWork, Job, Profile } from '@shared/types'

export interface Eligibility {
  eligible: boolean
  /** i18n key explaining the decision, empty when eligible without caveats. */
  noteKey: string
}

export function canWorkIn(profile: Profile, country: string): CanWork {
  return (
    profile.workAuthorizations.find((w) => w.country === country)?.canWork ?? profile.defaultCanWork
  )
}

const RESIDENCY_PATTERNS: [RegExp, string][] = [
  [/\b(us|u\.s\.|usa|united states)[\s-]*(only|based)\b/i, 'US'],
  [
    /\b(must|need to|required to) (be )?(reside|live|be (located|based)) in the (us|u\.s\.|usa|united states)\b/i,
    'US'
  ],
  [/\b(legally )?authori[sz]ed to work in the (us|u\.s\.|united states)\b/i, 'US'],
  [/\bwithin the (us|u\.s\.|usa|united states)\b/i, 'US'],
  [/\b(canada)[\s-]*(only|based)\b/i, 'CA'],
  [/\b(uk|united kingdom)[\s-]*(only|based)\b/i, 'GB'],
  [/\b(must|need to) (be )?(reside|live|be (located|based)) in canada\b/i, 'CA'],
  [/\b(must|need to) (be )?(reside|live|be (located|based)) in the (uk|united kingdom)\b/i, 'GB']
]

/**
 * For a remote job, the country the worker must live in, when the ad says so:
 * a location like "Remote - US" / "Remote, Canada", or text like "US only".
 * Returns null when the job is open to people abroad or nothing is said.
 */
export function remoteResidency(
  job: Pick<Job, 'country' | 'workMode' | 'city' | 'description'>
): string | null {
  if (job.workMode !== 'remote') return null
  const city = job.city ?? ''
  if (/remote|anywhere/i.test(city) && !/worldwide|anywhere in the world|global/i.test(city)) {
    const c = guessCountry(city.replace(/remote|anywhere/gi, ' '))
    if (c) return c
  }
  const text = `${city} ${(job.description ?? '').slice(0, 4000)}`
  for (const [re, code] of RESIDENCY_PATTERNS) if (re.test(text)) return code
  return null
}

/** Decides whether the user can legally take a job, from their work rights per country. */
export function checkEligibility(
  profile: Profile,
  job: Pick<Job, 'country' | 'workMode' | 'employmentType'> &
    Partial<Pick<Job, 'city' | 'description'>>
): Eligibility {
  const residency = remoteResidency({ city: '', description: '', ...job })
  if (residency && residency !== profile.country && canWorkIn(profile, residency) !== 'full') {
    return { eligible: false, noteKey: 'elig.remoteResidency' }
  }
  if (job.country === 'REMOTE' || job.country === '') {
    return job.workMode === 'remote'
      ? { eligible: true, noteKey: '' }
      : { eligible: true, noteKey: 'elig.unknownCountry' }
  }
  const rule = canWorkIn(profile, job.country)
  const remote = job.workMode === 'remote'
  const unknownMode = job.workMode === 'unknown'
  const type = job.employmentType
  switch (rule) {
    case 'full':
      return { eligible: true, noteKey: '' }
    case 'none':
      return { eligible: false, noteKey: 'elig.noRights' }
    case 'student_part_time':
      if (type === 'part_time' || type === 'internship') return { eligible: true, noteKey: '' }
      if (type === 'unknown') return { eligible: true, noteKey: 'elig.checkHours' }
      return { eligible: false, noteKey: 'elig.studentPartTime' }
    case 'remote_only':
      if (remote) return { eligible: true, noteKey: '' }
      if (unknownMode) return { eligible: true, noteKey: 'elig.checkRemote' }
      return { eligible: false, noteKey: 'elig.remoteOnly' }
    case 'internship_only':
      if (type === 'internship') return { eligible: true, noteKey: '' }
      if (type === 'unknown') return { eligible: true, noteKey: 'elig.checkInternship' }
      return { eligible: false, noteKey: 'elig.internshipOnly' }
    case 'remote_or_internship':
      if (remote || type === 'internship') return { eligible: true, noteKey: '' }
      if (unknownMode || type === 'unknown')
        return { eligible: true, noteKey: 'elig.checkRemoteOrInternship' }
      return { eligible: false, noteKey: 'elig.remoteOrInternship' }
  }
}
