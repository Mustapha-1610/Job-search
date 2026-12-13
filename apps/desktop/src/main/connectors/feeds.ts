import { feedConnector, labelled, splitTitle, wpJobManager, type FeedSpec } from './feed'
import type { SearchQuery, SourceConnector } from './types'
import { topTerms } from './types'

/**
 * Job boards that publish an RSS or Atom feed. Each one was probed from CI
 * (scripts/scout) and its terms are recorded in docs/sources/<id>.md. Feeds
 * are read once per search and filtered here; every card links back to the board.
 */
const once = (url: string) => (): string[] => [url]

/** We Work Remotely category feeds for the chosen targets' job families. */
const WWR_CATEGORIES: Record<string, string> = {
  software: 'remote-programming-jobs',
  data: 'remote-programming-jobs',
  it: 'remote-devops-sysadmin-jobs',
  support: 'remote-customer-support-jobs',
  design: 'remote-design-jobs',
  product: 'remote-product-jobs',
  marketing: 'remote-sales-and-marketing-jobs',
  sales: 'remote-sales-and-marketing-jobs',
  finance: 'remote-management-and-finance-jobs',
  admin: 'all-other-remote-jobs',
  hr: 'all-other-remote-jobs'
}

function wwrUrls(q: SearchQuery): string[] {
  const cats = [
    ...new Set(q.titles.map((t) => WWR_CATEGORIES[t.family ?? '']).filter(Boolean))
  ] as string[]
  if (cats.length === 0) return ['https://weworkremotely.com/remote-jobs.rss']
  return cats.map((c) => `https://weworkremotely.com/categories/${c}.rss`)
}

/** Strips "Remote" decorations job boards add to titles ("Remote X at Y", "X (Remote)"). */
const tidy = (t: string): string =>
  t
    .replace(/^\s*remote\s+/i, '')
    .replace(/\s*\((remote|full[- ]time|part[- ]time)\)\s*/gi, ' ')
    .trim()

export const FEED_SPECS: FeedSpec[] = [
  // ── Remote job boards ─────────────────────────────────────────────
  {
    id: 'weworkremotely',
    name: 'We Work Remotely',
    homepage: 'https://weworkremotely.com',
    credit: 'We Work Remotely',
    kind: 'remote_feed',
    regions: 'global',
    remote: true,
    urls: wwrUrls,
    map: (it) => {
      const { title, company } = splitTitle(it.title, 'colon')
      return {
        title: title.replace(/\s*\((full[- ]time|part[- ]time|contract)\)\s*$/i, ''),
        company,
        location: it.fields.region || 'Anywhere',
        employment: it.fields.type ?? ''
      }
    }
  },
  {
    id: 'jobspresso',
    name: 'Jobspresso',
    homepage: 'https://jobspresso.co',
    credit: 'Jobspresso',
    kind: 'remote_feed',
    regions: 'global',
    remote: true,
    urls: once('https://jobspresso.co/?feed=job_feed'),
    map: (it) => {
      const [company = '', location = ''] = (it.fields['dc:creator'] ?? '')
        .split(/<br\s*\/?>|⚲/i)
        .map((s) => s.replace(/&nbsp;|\u00a0/g, ' ').trim())
        .filter(Boolean)
      return { company, location: location || 'Remote' }
    }
  },
  {
    id: 'nodesk',
    name: 'NoDesk',
    homepage: 'https://nodesk.co/remote-jobs/',
    credit: 'NoDesk',
    kind: 'remote_feed',
    regions: 'global',
    remote: true,
    urls: once('https://nodesk.co/remote-jobs/index.xml'),
    map: (it) => splitTitle(it.title, 'at')
  },
  {
    id: 'remoteyeah',
    name: 'RemoteYeah',
    homepage: 'https://remoteyeah.com',
    credit: 'RemoteYeah',
    kind: 'remote_feed',
    regions: 'global',
    remote: true,
    urls: once('https://remoteyeah.com/rss.xml'),
    map: (it) => {
      const { title } = splitTitle(tidy(it.title), 'at')
      return {
        title,
        company: it.fields.company ?? '',
        location: labelled(it.description, ['Locations']),
        employment: labelled(it.description, ['Employments'])
      }
    }
  },
  {
    id: 'realworkfromanywhere',
    name: 'Real Work From Anywhere',
    homepage: 'https://www.realworkfromanywhere.com',
    credit: 'Real Work From Anywhere',
    kind: 'remote_feed',
    regions: 'global',
    remote: true,
    urls: once('https://www.realworkfromanywhere.com/rss.xml'),
    map: (it) => {
      const { title, company } = splitTitle(tidy(it.title), 'at')
      return { title, company, location: 'Anywhere' }
    }
  },
  {
    id: 'virtualvocations',
    name: 'Virtual Vocations',
    homepage: 'https://www.virtualvocations.com',
    credit: 'Virtual Vocations',
    kind: 'remote_feed',
    regions: 'global',
    remote: true,
    urls: once('https://www.virtualvocations.com/rss')
  },
  {
    id: 'remotewoman',
    name: 'Remote Woman',
    homepage: 'https://remotewoman.com',
    credit: 'Remote Woman',
    kind: 'remote_feed',
    regions: 'global',
    remote: true,
    urls: once('https://remotewoman.com/?feed=job_feed'),
    map: (it) => {
      const m = stripTags(it.description).match(/^\s*(.{2,60}?) is hiring an? /i)
      return { ...wpJobManager(it), company: wpJobManager(it).company || (m?.[1] ?? '') }
    }
  },

  // ── Tech and design niche boards ─────────────────────────────────
  {
    id: 'pythonjobs',
    name: 'Python.org Jobs',
    homepage: 'https://www.python.org/jobs/',
    credit: 'Python.org Job Board',
    kind: 'job_board',
    regions: 'global',
    tags: ['tech'],
    families: ['software', 'data'],
    urls: once('https://www.python.org/jobs/feed/rss/'),
    map: (it) => {
      const { title, company } = splitTitle(it.title, 'comma')
      const location =
        stripTags(it.description)
          .split(/\s{2,}|\n/)[0]
          ?.slice(0, 80) ?? ''
      return { title, company, location }
    }
  },
  {
    id: 'djangojobs',
    name: 'Django Jobs',
    homepage: 'https://djangojobs.net',
    credit: 'Django Jobs',
    kind: 'job_board',
    regions: 'global',
    tags: ['tech'],
    families: ['software'],
    urls: once('https://djangojobs.net/jobs/feed/'),
    map: (it) => ({
      ...splitTitle(it.title, 'at'),
      location: labelled(it.description.replace(/<\/p>/g, '\n'), ['Location']),
      employment: labelled(it.description.replace(/<\/p>/g, '\n'), ['Employment type'])
    })
  },
  {
    id: 'vuejobs',
    name: 'VueJobs',
    homepage: 'https://vuejobs.com',
    credit: 'VueJobs',
    kind: 'job_board',
    regions: 'global',
    tags: ['tech'],
    families: ['software'],
    urls: once('https://vuejobs.com/feed'),
    map: (it) => ({
      company: labelled(it.description, ['Employer']),
      location: labelled(it.description, ['Location'])
    })
  },
  {
    id: 'golangprojects',
    name: 'Golang Projects',
    homepage: 'https://www.golangprojects.com',
    credit: 'Golangprojects',
    kind: 'job_board',
    regions: 'global',
    tags: ['tech'],
    families: ['software'],
    urls: once('https://www.golangprojects.com/rss.xml'),
    map: (it) => ({
      ...splitTitle(it.title, 'atsign'),
      location: stripTags(it.description).split(' - ')[0]?.slice(0, 80) ?? ''
    })
  },
  {
    id: 'elixirjobs',
    name: 'Elixir Jobs',
    homepage: 'https://elixirjobs.net',
    credit: 'Elixir Jobs',
    kind: 'job_board',
    regions: 'global',
    tags: ['tech'],
    families: ['software'],
    urls: once('https://elixirjobs.net/rss'),
    map: (it) => ({
      location: labelled(it.description, ['Job location']),
      employment: labelled(it.description, ['Job type']),
      workMode: /Job place:\s*Remote/i.test(it.description) ? 'remote' : undefined
    })
  },
  {
    id: 'wordpressjobs',
    name: 'WordPress Jobs',
    homepage: 'https://jobs.wordpress.net',
    credit: 'jobs.wordpress.net',
    kind: 'job_board',
    regions: 'global',
    tags: ['tech'],
    families: ['software', 'design', 'marketing'],
    urls: once('https://jobs.wordpress.net/feed/')
  },
  {
    id: 'cryptojobslist',
    name: 'Crypto Jobs List',
    homepage: 'https://cryptojobslist.com',
    credit: 'Crypto Jobs List',
    kind: 'job_board',
    regions: 'global',
    tags: ['tech'],
    families: ['software', 'data', 'marketing', 'support', 'product'],
    urls: once('https://cryptojobslist.com/rss'),
    map: (it) => {
      // Links look like /jobs/<title>-<city>-at-<company>; the title stays as given.
      const m = it.link.match(/-at-([a-z0-9-]+?)(?:\?|$)/i)
      return { company: m ? m[1]!.replace(/-/g, ' ') : '' }
    }
  },
  {
    id: 'cryptocurrencyjobs',
    name: 'Cryptocurrency Jobs',
    homepage: 'https://cryptocurrencyjobs.co',
    credit: 'Cryptocurrency Jobs',
    kind: 'job_board',
    regions: 'global',
    tags: ['tech'],
    families: ['software', 'data', 'marketing', 'support', 'product', 'finance'],
    urls: once('https://cryptocurrencyjobs.co/index.xml'),
    map: (it) => ({
      ...splitTitle(it.title, 'at'),
      workMode: /100% remote|work remotely/i.test(it.description) ? 'remote' : undefined
    })
  },
  {
    id: 'authenticjobs',
    name: 'Authentic Jobs',
    homepage: 'https://authenticjobs.com',
    credit: 'Authentic Jobs',
    kind: 'job_board',
    regions: 'global',
    tags: ['tech', 'design'],
    families: ['software', 'design', 'product', 'marketing'],
    urls: once('https://authenticjobs.com/?feed=job_feed'),
    map: (it) => splitTitle(it.title, 'at')
  },
  {
    id: 'fossjobs',
    name: 'FOSS Jobs',
    homepage: 'https://www.fossjobs.net',
    credit: 'fossjobs.net',
    kind: 'job_board',
    regions: 'global',
    tags: ['tech'],
    families: ['software', 'it', 'data'],
    urls: once('https://www.fossjobs.net/rss/all/'),
    map: (it) => ({ location: labelled(it.description, ['Location']) })
  },
  {
    id: 'dribbble',
    name: 'Dribbble Jobs',
    homepage: 'https://dribbble.com/jobs',
    credit: 'Dribbble',
    kind: 'job_board',
    regions: 'global',
    tags: ['design'],
    families: ['design', 'product'],
    urls: once('https://dribbble.com/jobs.rss'),
    map: (it) => {
      const m = it.title.match(/^(.*?) is hiring for a position of (.*?)(?: in (.*))?$/i)
      return m
        ? { company: m[1]!, title: m[2]!, location: m[3] ?? '' }
        : { company: it.fields['dc:creator'] ?? '' }
    }
  },
  {
    id: 'coroflot',
    name: 'Coroflot',
    homepage: 'https://www.coroflot.com/design-jobs',
    credit: 'Coroflot',
    kind: 'job_board',
    regions: 'global',
    tags: ['design'],
    families: ['design'],
    urls: once('https://www.coroflot.com/jobs/rss'),
    map: (it) => {
      const m = it.title.match(/^(.*?) is seeking an? (.*)$/i)
      return {
        company: m?.[1] ?? '',
        title: m?.[2] ?? it.title,
        location: stripTags(it.description)
      }
    }
  },
  {
    id: 'opensourcedesign',
    name: 'Open Source Design Jobs',
    homepage: 'https://opensourcedesign.net/jobs/',
    credit: 'Open Source Design',
    kind: 'job_board',
    regions: 'global',
    tags: ['design', 'impact'],
    families: ['design'],
    urls: once('https://opensourcedesign.net/jobs/feed.xml'),
    map: (it) => ({ company: it.fields['dc:creator'] ?? '' })
  },
  {
    id: 'techjobsforgood',
    name: 'Tech Jobs for Good',
    homepage: 'https://techjobsforgood.com',
    credit: 'Tech Jobs for Good',
    kind: 'job_board',
    regions: 'global',
    tags: ['tech', 'impact'],
    families: ['software', 'data', 'it', 'support', 'design', 'product'],
    urls: once('https://techjobsforgood.com/jobs/rss')
  },

  // ── National job boards ──────────────────────────────────────────
  {
    id: 'tecnoempleo',
    name: 'Tecnoempleo (Spain)',
    homepage: 'https://www.tecnoempleo.com',
    credit: 'Tecnoempleo',
    kind: 'job_board',
    regions: ['ES'],
    tags: ['tech'],
    country: 'ES',
    urls: once('https://www.tecnoempleo.com/alertas-empleo-rss.php'),
    map: (it) => ({
      company: labelled(it.description, ['Empresa']),
      location: labelled(it.description, ['Población', 'Provincia']),
      workMode: /teletrabajo|remoto|100% remote/i.test(it.description)
        ? 'remote'
        : /h[íi]brido/i.test(it.description)
          ? 'hybrid'
          : undefined
    })
  },
  {
    id: 'ticjob',
    name: 'ticjob.es (Spain)',
    homepage: 'https://ticjob.es',
    credit: 'ticjob.es',
    kind: 'job_board',
    regions: ['ES'],
    tags: ['tech'],
    country: 'ES',
    urls: once('https://www.ticjob.es/rss'),
    map: (it) => {
      // "Title - Mode - Company - City,Province,Postcode,ES"
      const parts = it.title.split(' - ').map((s) => s.trim())
      const location = parts.length >= 3 ? (parts.at(-1) ?? '') : ''
      const company = parts.length >= 3 ? (parts.at(-2) ?? '') : ''
      const mode = parts.find((p) => /^(h[íi]brido|remoto|presencial|teletrabajo)$/i.test(p))
      return {
        title: parts[0] ?? it.title,
        company,
        location: location.split(',')[0] ?? '',
        workMode: mode
          ? /remoto|teletrabajo/i.test(mode)
            ? 'remote'
            : /h[íi]brido/i.test(mode)
              ? 'hybrid'
              : 'onsite'
          : undefined
      }
    }
  },
  {
    id: 'netempregos',
    name: 'Net-Empregos (Portugal)',
    homepage: 'https://www.net-empregos.com',
    credit: 'Net-Empregos',
    kind: 'job_board',
    regions: ['PT'],
    country: 'PT',
    urls: once('https://www.net-empregos.com/rss.asp'),
    map: (it) => ({
      company: it.fields['dc:creator'] || labelled(it.description, ['Empresa']),
      location: labelled(it.description, ['Zona'])
    })
  },
  {
    id: 'berlinstartupjobs',
    name: 'Berlin Startup Jobs',
    homepage: 'https://berlinstartupjobs.com',
    credit: 'Berlin Startup Jobs',
    kind: 'job_board',
    regions: ['DE'],
    tags: ['startups'],
    country: 'DE',
    urls: once('https://berlinstartupjobs.com/feed/'),
    map: (it) => {
      const [title, company] = it.title.split(' // ')
      return { title: title ?? it.title, company: company ?? '', location: 'Berlin' }
    }
  },
  {
    id: 'ukstartupjobs',
    name: 'UK Startup Jobs',
    homepage: 'https://www.ukstartupjobs.com',
    credit: 'UK Startup Jobs',
    kind: 'job_board',
    regions: ['GB'],
    tags: ['startups'],
    country: 'GB',
    urls: once('https://www.ukstartupjobs.com/?feed=job_feed'),
    map: (it) => ({ ...wpJobManager(it), employment: '' })
  },
  {
    id: 'w4mp',
    name: 'W4MP Jobs (UK Parliament)',
    homepage: 'https://www.w4mpjobs.org',
    credit: 'W4MP Jobs',
    kind: 'job_board',
    regions: ['GB'],
    tags: ['public_sector'],
    country: 'GB',
    urls: once('https://www.w4mpjobs.org/rss.aspx'),
    map: (it) => ({ company: it.fields.author ?? '', location: it.fields.category ?? '' })
  },
  {
    id: 'jobbank',
    name: 'Job Bank (Canada)',
    homepage: 'https://www.jobbank.gc.ca',
    credit: 'Job Bank, Government of Canada',
    kind: 'public_service',
    regions: ['CA'],
    tags: ['public_sector'],
    country: 'CA',
    serverSearch: true,
    // The RSS search answers 25 newest ads per word, so ask per target word.
    urls: (q) =>
      (q.keywords.length ? topTerms(q, 2, 4) : ['']).map(
        (w) =>
          `https://www.jobbank.gc.ca/jobsearch/feed/jobSearchRSSfeed?searchstring=${encodeURIComponent(w)}&sort=D`
      ),
    map: (it) => {
      const s = it.description
      const company = labelled(s, ['Employer'])
      const location = labelled(s, ['Location'])
      return {
        // Job Bank titles are the occupation as typed by the employer.
        title: it.title,
        company,
        location,
        salary: labelled(s, ['Salary'])
      }
    }
  }
]

function stripTags(s: string): string {
  return s
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export const feedConnectors = (): SourceConnector[] => FEED_SPECS.map(feedConnector)
