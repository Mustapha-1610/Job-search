import * as cheerio from 'cheerio'
import { XMLParser } from 'fast-xml-parser'
import { findJsonLdJobs } from '../platform/check'
import type { SourceConnector } from './types'
import { countryFor, finish, matchesQuery, stripHtml, toEmployment, toWorkMode } from './util'

export interface UserSourceConfig {
  kind: 'jsonld' | 'rss'
  url: string
  name: string
}

interface JsonLdJob {
  title?: string
  description?: string
  datePosted?: string
  employmentType?: string | string[]
  hiringOrganization?: { name?: string }
  jobLocation?:
    | { address?: { addressLocality?: string; addressCountry?: string | { name?: string } } }
    | { address?: { addressLocality?: string; addressCountry?: string } }[]
  jobLocationType?: string
  url?: string
  identifier?: { value?: string } | string
}

/** A source the user added in "Add a platform" (careers page with JSON-LD, or an RSS feed). */
export function userSourceConnector(id: string, cfg: UserSourceConfig): SourceConnector {
  return {
    id,
    name: cfg.name,
    homepage: cfg.url,
    kind: 'ats',
    regions: 'global',
    applyMode: 'manual',
    credit: cfg.name,
    covers: () => true,
    async *search(q, ctx) {
      if (cfg.kind === 'rss') {
        const xml = await ctx.fetchText(cfg.url)
        const doc = new XMLParser({ ignoreAttributes: false }).parse(xml) as {
          rss?: { channel?: { item?: unknown } }
          feed?: { entry?: unknown }
        }
        const raw = doc.rss?.channel?.item ?? doc.feed?.entry ?? []
        const items = (Array.isArray(raw) ? raw : [raw]) as {
          title?: string
          link?: string | { '@_href'?: string }
          description?: string
          pubDate?: string
          guid?: unknown
          updated?: string
        }[]
        for (const it of items) {
          const link = typeof it.link === 'string' ? it.link : (it.link?.['@_href'] ?? '')
          const desc = stripHtml(String(it.description ?? ''))
          const job = finish(
            {
              sourceId: id,
              sourceJobId: link || String(it.title),
              url: link,
              applyUrl: link,
              company: cfg.name,
              title: String(it.title ?? ''),
              country: countryFor(null, desc, toWorkMode(desc)),
              city: '',
              workMode: toWorkMode(`${it.title} ${desc}`),
              employmentType: toEmployment(String(it.title)),
              postedAt:
                it.pubDate || it.updated
                  ? new Date(String(it.pubDate ?? it.updated)).toISOString()
                  : null,
              salaryText: '',
              description: desc
            },
            'manual'
          )
          if (matchesQuery(job, q)) yield job
        }
        return
      }
      // JSON-LD: the page itself plus up to 25 linked job pages on the same site.
      const html = await ctx.fetchText(cfg.url)
      const origin = new URL(cfg.url).origin
      const pages: { url: string; jobs: unknown[] }[] = [
        { url: cfg.url, jobs: findJsonLdJobs(html) }
      ]
      const $ = cheerio.load(html)
      const links = [
        ...new Set(
          $('a[href]')
            .map((_, a) => $(a).attr('href'))
            .get()
        )
      ]
        .map((h) => {
          try {
            return new URL(h, cfg.url).toString()
          } catch {
            return ''
          }
        })
        .filter(
          (h) =>
            h.startsWith(origin) &&
            /job|career|position|offre|lavora|vacanc|stelle/i.test(h) &&
            h !== cfg.url
        )
        .slice(0, 25)
      for (const link of links) {
        if (ctx.signal.aborted) return
        try {
          pages.push({ url: link, jobs: findJsonLdJobs(await ctx.fetchText(link)) })
        } catch {
          // skip broken pages
        }
      }
      for (const page of pages) {
        for (const raw of page.jobs as JsonLdJob[]) {
          const loc = Array.isArray(raw.jobLocation) ? raw.jobLocation[0] : raw.jobLocation
          const country = loc?.address?.addressCountry
          const countryText = typeof country === 'string' ? country : (country?.name ?? '')
          const remote = raw.jobLocationType === 'TELECOMMUTE'
          const workMode = remote ? 'remote' : toWorkMode(raw.title)
          const jobUrl = raw.url ?? page.url
          const job = finish(
            {
              sourceId: id,
              sourceJobId:
                typeof raw.identifier === 'string'
                  ? raw.identifier
                  : (raw.identifier?.value ?? jobUrl),
              url: jobUrl,
              applyUrl: jobUrl,
              company: raw.hiringOrganization?.name ?? cfg.name,
              title: raw.title ?? '',
              country: countryFor(
                countryText.length === 2 ? countryText : null,
                `${loc?.address?.addressLocality ?? ''} ${countryText}`,
                workMode
              ),
              city: loc?.address?.addressLocality ?? '',
              workMode,
              employmentType: toEmployment(
                Array.isArray(raw.employmentType) ? raw.employmentType[0] : raw.employmentType
              ),
              postedAt: raw.datePosted ? new Date(raw.datePosted).toISOString() : null,
              salaryText: '',
              description: stripHtml(raw.description ?? '')
            },
            'manual'
          )
          if (matchesQuery(job, q)) yield job
        }
      }
    }
  }
}
