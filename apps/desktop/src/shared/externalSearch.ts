// Links that open a ready-made search on sites the app never reads itself
// (LinkedIn, Indeed, Google Jobs...). The user browses there and pastes back the
// results page or the jobs they like; nothing is fetched automatically.
import type { EmploymentType, PostedWithin, WorkMode } from './types'

export interface ExternalQuery {
  title: string
  /** ISO code, or "REMOTE" for remote anywhere. */
  country: string
  /** English country name for the location box. */
  countryName: string
  workModes: WorkMode[]
  employmentTypes: EmploymentType[]
  postedWithin: PostedWithin
}

const SECONDS: Record<PostedWithin, number | null> = {
  '1d': 86_400,
  '3d': 3 * 86_400,
  '7d': 7 * 86_400,
  '14d': 14 * 86_400,
  '30d': 30 * 86_400,
  any: null
}

export function linkedInUrl(q: ExternalQuery): string {
  const p = new URLSearchParams({ keywords: q.title })
  if (q.country !== 'REMOTE') p.set('location', q.countryName)
  const s = SECONDS[q.postedWithin]
  if (s) p.set('f_TPR', `r${s}`)
  const modes = q.country === 'REMOTE' ? ['remote'] : q.workModes
  const wt = modes.map((m) => ({ onsite: '1', remote: '2', hybrid: '3' })[m]).filter(Boolean)
  if (wt.length) p.set('f_WT', wt.join(','))
  const jt = q.employmentTypes
    .map((e) => ({ full_time: 'F', part_time: 'P', contract: 'C', internship: 'I' })[e])
    .filter(Boolean)
  if (jt.length) p.set('f_JT', jt.join(','))
  return `https://www.linkedin.com/jobs/search/?${p.toString()}`
}

export const INDEED_HOST: Record<string, string> = {
  IT: 'it.indeed.com',
  FR: 'fr.indeed.com',
  BE: 'be.indeed.com',
  DE: 'de.indeed.com',
  AT: 'at.indeed.com',
  CH: 'ch.indeed.com',
  ES: 'es.indeed.com',
  PT: 'pt.indeed.com',
  NL: 'nl.indeed.com',
  LU: 'lu.indeed.com',
  IE: 'ie.indeed.com',
  GB: 'uk.indeed.com',
  SE: 'se.indeed.com',
  DK: 'dk.indeed.com',
  NO: 'no.indeed.com',
  FI: 'fi.indeed.com',
  PL: 'pl.indeed.com',
  CZ: 'cz.indeed.com',
  HU: 'hu.indeed.com',
  RO: 'ro.indeed.com',
  GR: 'gr.indeed.com',
  US: 'www.indeed.com',
  CA: 'ca.indeed.com',
  MX: 'mx.indeed.com',
  BR: 'br.indeed.com',
  AR: 'ar.indeed.com',
  AE: 'ae.indeed.com',
  QA: 'qa.indeed.com',
  SA: 'sa.indeed.com',
  KW: 'kw.indeed.com',
  BH: 'bh.indeed.com',
  OM: 'om.indeed.com',
  EG: 'eg.indeed.com',
  MA: 'ma.indeed.com',
  IN: 'in.indeed.com',
  SG: 'sg.indeed.com',
  AU: 'au.indeed.com',
  NZ: 'nz.indeed.com',
  JP: 'jp.indeed.com'
}

export function indeedUrl(q: ExternalQuery): string {
  const host = INDEED_HOST[q.country] ?? 'www.indeed.com'
  const p = new URLSearchParams({ q: q.title })
  const local = INDEED_HOST[q.country] !== undefined
  if (q.country === 'REMOTE') p.set('l', 'Remote')
  else if (!local) p.set('l', q.countryName)
  const s = SECONDS[q.postedWithin]
  if (s) p.set('fromage', String(Math.round(s / 86_400)))
  const jt = q.employmentTypes[0]
  if (jt)
    p.set(
      'jt',
      {
        full_time: 'fulltime',
        part_time: 'parttime',
        contract: 'contract',
        internship: 'internship'
      }[jt]
    )
  let url = `https://${host}/jobs?${p.toString()}`
  // Indeed's "Remote" filter.
  if (q.country !== 'REMOTE' && q.workModes.length === 1 && q.workModes[0] === 'remote')
    url += '&sc=0kf%3Aattr%28DSQF7%29%3B'
  return url
}

export function googleJobsUrl(q: ExternalQuery): string {
  const where = q.country === 'REMOTE' ? 'remote' : q.countryName
  const words = [q.title, ...q.employmentTypes.map((e) => e.replace('_', '-')), 'jobs', where]
  return `https://www.google.com/search?${new URLSearchParams({ q: words.join(' '), ibp: 'htl;jobs' }).toString()}`
}

const slug = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

function welcomeToTheJungleUrl(q: ExternalQuery): string {
  const p = new URLSearchParams({ query: q.title })
  if (q.country !== 'REMOTE') p.append('refinementList[offices.country_code][]', q.country)
  if (q.employmentTypes.includes('internship'))
    p.append('refinementList[contract_type][]', 'internship')
  if (q.country === 'REMOTE' || (q.workModes.length === 1 && q.workModes[0] === 'remote'))
    p.append('refinementList[remote][]', 'fulltime')
  return `https://www.welcometothejungle.com/fr/jobs?${p.toString()}`
}

function helloWorkUrl(q: ExternalQuery): string {
  const p = new URLSearchParams({ k: q.title })
  if (q.employmentTypes.includes('internship')) p.set('c', 'Stage')
  return `https://www.hellowork.com/fr-fr/emploi/recherche.html?${p.toString()}`
}

const STEPSTONE: Record<string, { host: string; intern: string }> = {
  DE: { host: 'www.stepstone.de', intern: 'praktikum' },
  AT: { host: 'www.stepstone.at', intern: 'praktikum' },
  BE: { host: 'www.stepstone.be', intern: 'stage' },
  NL: { host: 'www.stepstone.nl', intern: 'stage' },
  GB: { host: 'www.totaljobs.com', intern: 'internship' }
}

function stepStoneUrl(q: ExternalQuery): string {
  const { host, intern } = STEPSTONE[q.country]!
  const words = q.employmentTypes.includes('internship') ? `${q.title} ${intern}` : q.title
  return `https://${host}/jobs/${slug(words)}`
}

export interface ExternalSite {
  name: string
  url: string
}

/** Every site with a ready-made search for the chosen country, biggest first. */
export function externalSites(q: ExternalQuery): ExternalSite[] {
  const french = ['FR', 'BE', 'CH', 'LU', 'REMOTE'].includes(q.country)
  return [
    { name: 'LinkedIn', url: linkedInUrl(q) },
    { name: 'Indeed', url: indeedUrl(q) },
    { name: 'Google Jobs', url: googleJobsUrl(q) },
    ...(french ? [{ name: 'Welcome to the Jungle', url: welcomeToTheJungleUrl(q) }] : []),
    ...(q.country === 'FR' ? [{ name: 'HelloWork', url: helloWorkUrl(q) }] : []),
    ...(STEPSTONE[q.country]
      ? [{ name: q.country === 'GB' ? 'Totaljobs' : 'StepStone', url: stepStoneUrl(q) }]
      : [])
  ]
}
