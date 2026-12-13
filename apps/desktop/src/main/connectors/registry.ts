import type { SourceInfo } from '@shared/types'
import { companyBoardsConnector } from './boards'
import { eures } from './eures'
import { baJobsuche, jobtech } from './national'
import { himalayas, jobicy, remoteok, remotive } from './remote'
import type { CompanyBoard, ConnectorContext, SourceConnector } from './types'
import type { DropReason } from '@shared/types'
import { explainQuery } from './util'

export function builtInConnectors(extraBoards: () => CompanyBoard[]): SourceConnector[] {
  return [
    eures,
    baJobsuche,
    jobtech,
    remotive,
    himalayas,
    jobicy,
    remoteok,
    companyBoardsConnector(extraBoards)
  ]
}

export function toSourceInfo(c: SourceConnector, enabled: boolean): SourceInfo {
  return {
    id: c.id,
    name: c.name,
    homepage: c.homepage,
    kind: c.kind,
    regions: c.regions,
    applyMode: c.applyMode,
    enabled,
    credit: c.credit
  }
}

const UA = 'JobFinder/0.2 (desktop job search app; +https://github.com/Mustapha-1610/job-search)'

/** HTTP helpers with timeout, a clear user agent and one polite retry on 429/401 rate limits. */
export function createContext(
  signal: AbortSignal,
  log: (m: string) => void,
  fetchImpl: typeof fetch = fetch,
  onDrop: (reason: DropReason) => void = () => {}
): ConnectorContext {
  const request = async (url: string, init?: RequestInit): Promise<Response> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await fetchImpl(url, {
        ...init,
        headers: {
          'user-agent': UA,
          accept: 'application/json, text/plain, */*',
          ...(init?.headers ?? {})
        },
        signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)])
      })
      if (
        (res.status === 429 || (res.status === 401 && url.includes('europa.eu'))) &&
        attempt === 0
      ) {
        log(`Rate limited by ${new URL(url).host}, waiting before retrying`)
        await new Promise((r) => setTimeout(r, 20_000))
        continue
      }
      if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`)
      return res
    }
    throw new Error(`${new URL(url).host} is rate limiting requests`)
  }
  return {
    signal,
    log,
    keep: (job, q) => {
      const reason = explainQuery(job, q)
      if (reason) onDrop(reason)
      return reason === null
    },
    fetchJson: async <T>(url: string, init?: RequestInit) =>
      (await (await request(url, init)).json()) as T,
    fetchText: async (url, init) => (await request(url, init)).text()
  }
}
