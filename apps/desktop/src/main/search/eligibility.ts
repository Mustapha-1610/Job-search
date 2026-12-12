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

/** Decides whether the user can legally take a job, from their work rights per country. */
export function checkEligibility(
  profile: Profile,
  job: Pick<Job, 'country' | 'workMode' | 'employmentType'>
): Eligibility {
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
