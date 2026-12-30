/**
 * One address per job ad. Job sites add tracking parameters and use several
 * addresses for the same ad (emails, search pages, the ad itself), which would
 * store the same job many times.
 */
export function canonicalJobUrl(raw: string): string {
  let u: URL
  try {
    u = new URL(raw.trim().replace(/[.,;]+$/, ''))
  } catch {
    return raw.trim()
  }
  const host = u.hostname.toLowerCase().replace(/^m\./, '')
  if (host === 'linkedin.com' || host.endsWith('.linkedin.com')) {
    const id =
      u.pathname.match(/\/jobs\/view\/(?:[^/]*-)?(\d{6,})/)?.[1] ??
      u.searchParams.get('currentJobId')
    if (id) return `https://www.linkedin.com/jobs/view/${id}`
  }
  if (host === 'indeed.com' || host.endsWith('.indeed.com')) {
    const jk = u.searchParams.get('jk') ?? u.searchParams.get('vjk')
    if (jk) return `https://${host}/viewjob?jk=${jk}`
  }
  for (const k of [...u.searchParams.keys()])
    if (
      /^(utm_\w+|trk\w*|refid|trackingid|ref|referer|referrer|source|src|gh_src|lever-source.*|fbclid|gclid|mc_\w+|midtoken|midsig|eid|otptoken|position|pagenum|from)$/i.test(
        k
      )
    )
      u.searchParams.delete(k)
  u.hash = ''
  const query = u.searchParams.toString()
  return `https://${host}${u.pathname.replace(/\/+$/, '')}${query ? `?${query}` : ''}`
}

/** Site name for a job address ("fr.indeed.com" -> "indeed.com"). */
export function siteOf(url: string): string {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '')
    const parts = host.split('.')
    if (parts.length <= 2) return host
    return /^(co|com|org|net|ac)$/.test(parts.at(-2)!)
      ? parts.slice(-3).join('.')
      : parts.slice(-2).join('.')
  } catch {
    return ''
  }
}
