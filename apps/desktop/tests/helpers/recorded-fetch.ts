import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** One recorded HTTP exchange. Bodies are trimmed so fixtures stay small. */
export interface Recording {
  method: string
  url: string
  status: number
  contentType: string
  body: string
}

export const FIXTURE_DIR = join(__dirname, '../fixtures/sources')

/** Cuts long arrays to `keep` items and long strings to 1500 characters. */
export function trim(value: unknown, keep = 4, depth = 0): unknown {
  if (Array.isArray(value)) {
    // Prefer live items (lists such as Simplify's mark closed ones with active: false).
    const live = value.filter(
      (v) => !(v && typeof v === 'object' && (v as { active?: unknown }).active === false)
    )
    return (live.length ? live : value).slice(0, keep).map((v) => trim(v, keep, depth + 1))
  }
  if (typeof value === 'string') return value.length > 1500 ? `${value.slice(0, 1500)}…` : value
  if (value && typeof value === 'object' && depth < 8)
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, trim(v, keep, depth + 1)]))
  return value
}

/** Keeps the first `keep` items of an RSS/Atom/XML job feed and the document around them. */
export function trimXml(xml: string, keep: number): string {
  const re = /<\/(item|entry|job|vacancyDetails|position)>/g
  let end = -1
  let last = -1
  let n = 0
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    last = m.index + m[0].length
    if (++n === keep) end = last
  }
  if (end < 0 || end === last) return xml
  return xml.slice(0, end) + xml.slice(last)
}

/** A fetch that calls the network and keeps a trimmed copy of every answer. */
export function recordingFetch(store: Recording[]): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input)
    const res = await fetch(input, init)
    const text = await res.text()
    const contentType = res.headers.get('content-type') ?? ''
    let body = text
    if (contentType.includes('json') || /^\s*[[{]/.test(text)) {
      try {
        body = JSON.stringify(trim(JSON.parse(text)))
      } catch {
        // keep text
      }
    } else if (/<(item|entry|job|vacancyDetails|position)[\s>]/.test(text)) {
      body = trimXml(text, 5)
    } else if (body.length > 20_000) body = body.slice(0, 20_000)
    store.push({ method: init?.method ?? 'GET', url, status: res.status, contentType, body })
    return new Response(text, { status: res.status, headers: { 'content-type': contentType } })
  }) as typeof fetch
}

export function saveRecordings(name: string, store: Recording[]): void {
  mkdirSync(FIXTURE_DIR, { recursive: true })
  writeFileSync(join(FIXTURE_DIR, `${name}.json`), `${JSON.stringify(store, null, 1)}\n`)
}

export function hasFixture(name: string): boolean {
  return existsSync(join(FIXTURE_DIR, `${name}.json`))
}

/** A fetch that answers from a fixture file. Unknown URLs get a 404. */
export function replayFetch(name: string): typeof fetch {
  const store = JSON.parse(readFileSync(join(FIXTURE_DIR, `${name}.json`), 'utf8')) as Recording[]
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input)
    const method = init?.method ?? 'GET'
    const hit =
      store.find((r) => r.method === method && r.url === url) ??
      store.find((r) => r.method === method && r.url.split('?')[0] === url.split('?')[0])
    if (!hit) return new Response('not recorded', { status: 404 })
    return new Response(hit.body, {
      status: hit.status,
      headers: { 'content-type': hit.contentType }
    })
  }) as typeof fetch
}
