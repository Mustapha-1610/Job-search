import { XMLParser } from 'fast-xml-parser'
import type { TitleFamily } from '@shared/jobTitles'
import type { SourceTag } from '@shared/types'
import type { ConnectorContext, NormalizedJob, SearchQuery, SourceConnector } from './types'
import { countryFor, finish, isoDate, stripHtml, toEmployment, toWorkMode } from './util'

/** One entry of an RSS 2.0 or Atom feed, with every child element kept as text. */
export interface FeedItem {
  title: string
  link: string
  description: string
  published: string | null
  guid: string
  /** Every other child element as plain text, keyed by its tag name ("job_listing:company"). */
  fields: Record<string, string>
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  cdataPropName: false as unknown as string,
  parseTagValue: false,
  trimValues: true,
  processEntities: true,
  htmlEntities: true
})

function text(v: unknown): string {
  if (v === null || v === undefined) return ''
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return String(v)
  if (Array.isArray(v)) return v.map(text).filter(Boolean).join(', ')
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>
    if ('#text' in o) return text(o['#text'])
    if ('@_href' in o) return text(o['@_href'])
    return Object.entries(o)
      .filter(([k]) => !k.startsWith('@_'))
      .map(([, x]) => text(x))
      .filter(Boolean)
      .join(', ')
  }
  return ''
}

function linkOf(v: unknown): string {
  if (Array.isArray(v)) {
    const alt = v.find(
      (l) => typeof l === 'object' && l && (l as Record<string, unknown>)['@_rel'] !== 'self'
    )
    return linkOf(alt ?? v[0])
  }
  if (v && typeof v === 'object' && '@_href' in (v as object))
    return String((v as Record<string, unknown>)['@_href'])
  return text(v)
}

/** Parses RSS 2.0, RSS 1.0 and Atom feeds into flat items. */
export function parseFeed(xml: string): FeedItem[] {
  const doc = parser.parse(xml) as Record<string, unknown>
  const rss = doc.rss as { channel?: { item?: unknown } } | undefined
  const rdf = doc['rdf:RDF'] as { item?: unknown } | undefined
  const atom = doc.feed as { entry?: unknown } | undefined
  const raw = rss?.channel?.item ?? rdf?.item ?? atom?.entry ?? []
  const items = (Array.isArray(raw) ? raw : [raw]) as Record<string, unknown>[]
  return items
    .filter((it) => it && typeof it === 'object')
    .map((it) => {
      const fields: Record<string, string> = {}
      for (const [k, v] of Object.entries(it)) if (!k.startsWith('@_')) fields[k] = text(v)
      const description =
        fields['content:encoded'] || fields.description || fields.content || fields.summary || ''
      return {
        title: fields.title ?? '',
        link: linkOf(it.link) || fields.guid || fields.id || '',
        description,
        published:
          isoDate(fields.pubDate || fields.published || fields.updated || fields['dc:date']) ??
          null,
        guid: fields.guid || fields.id || '',
        fields
      }
    })
}

/** Finds "Label: value" in a feed description (e.g. "Employer: Acme", "Empresa: Acme"). */
export function labelled(html: string, labels: string[]): string {
  const plain = stripHtml(html).replace(/\u00a0/g, ' ')
  for (const label of labels) {
    const m = plain.match(new RegExp(`${label}\\s*:\\s*([^\\n•|]{1,120})`, 'i'))
    if (m) return m[1]!.trim()
  }
  return ''
}

/** "Role at Company", "Company: Role", "Role @ Company", "Role - Company", "Role, Company". */
export function splitTitle(
  title: string,
  style: 'at' | 'colon' | 'atsign' | 'dash' | 'comma'
): { title: string; company: string } {
  const t = title.trim()
  const patterns: Record<typeof style, RegExp> = {
    at: /^(.*)\s+at\s+([^,]+?)\s*$/i,
    colon: /^([^:]{1,80}):\s+(.*)$/,
    atsign: /^(.*)\s+@\s+(.*)$/,
    dash: /^(.*)\s+[-–]\s+([^-–]+)$/,
    comma: /^(.*),\s+([^,]+)$/
  }
  const m = t.match(patterns[style])
  if (!m) return { title: t, company: '' }
  return style === 'colon'
    ? { company: m[1]!.trim(), title: m[2]!.trim() }
    : { title: m[1]!.trim(), company: m[2]!.trim() }
}

export interface FeedSpec {
  id: string
  name: string
  homepage: string
  credit: string
  kind: SourceConnector['kind']
  regions: string[] | 'global'
  tags?: SourceTag[]
  /** Only run when a chosen target belongs to one of these job families (niche boards). */
  families?: TitleFamily[]
  /** Feed URLs for this search; several are fetched in turn and de-duplicated. */
  urls: (q: SearchQuery) => string[]
  /** Country of every job (national boards); otherwise guessed from the location. */
  country?: string
  /** Every job on this board is remote. */
  remote?: boolean
  /** Maps one feed item to a job's company, title, location and type. */
  map?: (it: FeedItem) => Partial<{
    title: string
    company: string
    location: string
    employment: string
    workMode: string
    salary: string
    url: string
    applyUrl: string
    skip: boolean
  }>
  /** The feed filters by the query itself, so keyword matching here is not needed. */
  serverSearch?: boolean
}

/** Default mapping for WordPress Job Manager feeds (job_listing:company etc.). */
export function wpJobManager(it: FeedItem): ReturnType<NonNullable<FeedSpec['map']>> {
  return {
    company: it.fields['job_listing:company'] ?? '',
    location: it.fields['job_listing:location'] ?? '',
    employment: it.fields['job_listing:job_type'] ?? ''
  }
}

export function relevantFor(families: TitleFamily[] | undefined) {
  return (q: SearchQuery): boolean =>
    !families ||
    q.titles.length === 0 ||
    q.titles.some((t) => !!t.family && families.includes(t.family as TitleFamily))
}

export function coversRegions(regions: string[] | 'global') {
  return (countries: string[]): boolean =>
    regions === 'global' ||
    countries.length === 0 ||
    countries.some((c) => regions.includes(c)) ||
    (regions.includes('REMOTE') && countries.includes('REMOTE'))
}

/** Remote-only feeds also match searches for any country, as the existing remote feeds do. */
export function feedConnector(spec: FeedSpec): SourceConnector {
  const covers = spec.remote ? () => true : coversRegions(spec.regions)
  return {
    id: spec.id,
    name: spec.name,
    homepage: spec.homepage,
    kind: spec.kind,
    regions: spec.regions,
    tags: spec.tags,
    applyMode: 'manual',
    credit: spec.credit,
    covers,
    relevant: relevantFor(spec.families),
    async *search(q, ctx) {
      const seen = new Set<string>()
      for (const url of spec.urls(q)) {
        if (ctx.signal.aborted) return
        const items = parseFeed(await ctx.fetchText(url))
        for (const it of items) {
          const job = feedItemToJob(spec, it)
          if (!job || seen.has(job.sourceJobId)) continue
          seen.add(job.sourceJobId)
          const query: SearchQuery = {
            ...q,
            countries: spec.remote ? [...q.countries, 'REMOTE'] : q.countries,
            keywords: spec.serverSearch ? [] : q.keywords
          }
          if (ctx.keep(job, query)) yield job
        }
      }
    }
  }
}

export function feedItemToJob(spec: FeedSpec, it: FeedItem): NormalizedJob | null {
  const m = spec.map?.(it) ?? {}
  if (m.skip) return null
  const title = stripHtml(m.title ?? it.title).trim()
  const url = m.url ?? it.link
  if (!title || !/^https?:\/\//.test(url)) return null
  const description = stripHtml(it.description)
  const location = stripHtml(m.location ?? '')
  const workMode = spec.remote
    ? 'remote'
    : toWorkMode(m.workMode ?? `${location} ${title}`, /\bremote\b|télétravail|remoto/i.test(title))
  const country = spec.country ?? countryFor(null, location, workMode)
  return finish(
    {
      sourceId: spec.id,
      sourceJobId: it.guid || url,
      url: url.replace(/^http:\/\//, 'https://'),
      applyUrl: m.applyUrl ?? '',
      company: stripHtml(m.company ?? '').trim(),
      title,
      country: spec.remote && !country ? 'REMOTE' : country,
      city: location || (spec.remote ? 'Remote' : ''),
      workMode,
      employmentType: toEmployment(m.employment ?? ''),
      postedAt: it.published,
      salaryText: m.salary ?? '',
      description
    },
    'manual'
  )
}

/** Fetches JSON or text with the context, for connectors with their own shapes. */
export type Ctx = ConnectorContext
