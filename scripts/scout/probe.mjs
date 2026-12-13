// Probes candidate job feeds and robots.txt; writes scout-results.json
import { writeFileSync } from 'node:fs'
import list from './candidates.mjs'
const extra = process.argv[2] ? (await import(process.argv[2])).default : []
const UA = 'JobFinder/0.3 (desktop job search app; +https://github.com/Mustapha-1610/job-search)'
function jsonFirst(body) { try { const d = JSON.parse(body); const arr = Array.isArray(d) ? d : Object.values(d).find(Array.isArray) ?? (d.data && Object.values(d.data).find(Array.isArray)); const cut = (o, n = 0) => Array.isArray(o) ? o.slice(0, 2).map((x) => cut(x, n + 1)) : o && typeof o === 'object' ? (n > 3 ? '{…}' : Object.fromEntries(Object.entries(o).slice(0, 40).map(([k, v]) => [k, cut(v, n + 1)]))) : typeof o === 'string' ? o.slice(0, 90) : o
    return JSON.stringify({ keys: Array.isArray(d) ? 'array' : Object.keys(d).slice(0, 20), meta: Array.isArray(d) ? null : cut(Object.fromEntries(Object.entries(d).filter(([, v]) => !Array.isArray(v)))), first: cut(arr?.[0] ?? arr?.[1]) }).slice(0, 6000) } catch { return '' } }
async function get(url) {
  const t0 = Date.now()
  try {
    const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json, application/rss+xml, application/xml, text/xml, */*' }, redirect: 'follow', signal: AbortSignal.timeout(20000) })
    const body = await res.text()
    return { url, final: res.url, status: res.status, type: res.headers.get('content-type') ?? '', bytes: body.length, ms: Date.now() - t0,
      looks: /^\s*[\[{]/.test(body) ? 'json' : /<rss|<feed|<urlset|<\?xml/i.test(body.slice(0, 500)) ? 'xml' : /<html/i.test(body.slice(0, 2000)) ? 'html' : 'other',
      items: (body.match(/<item[\s>]|<entry[\s>]|<job[\s>]|<position[\s>]/g) ?? []).length,
      sample: body.slice(0, 700), first: (body.match(/<(item|entry|job|vacancyDetails)[\s>][\s\S]*?<\/\1>/) ?? [''])[0].slice(0, 3000), json: /^\s*[\[{]/.test(body) ? jsonFirst(body) : '' }
  } catch (e) { return { url, error: String(e.cause?.code ?? e.message ?? e) } }
}
const out = []
const all = process.env.ONLY_EXTRA ? extra : [...list, ...extra]
let i = 0
async function worker() {
  while (i < all.length) {
    const [id, region, ...urls] = all[i++]
    const host = new URL(urls[0]).origin
    const robots = urls[0].endsWith('robots.txt') ? null : await get(`${host}/robots.txt`)
    const results = []
    for (const u of urls) results.push(await get(u))
    out.push({ id, region, robots: robots ? { status: robots.status, text: robots.sample ? undefined : undefined } : null, robotsText: robots?.status === 200 ? (await (await fetch(`${host}/robots.txt`, { headers: { 'user-agent': UA } }).catch(() => null))?.text().catch(() => ''))?.slice(0, 3000) : '', results })
  }
}
await Promise.all(Array.from({ length: 8 }, worker))
writeFileSync('scout-results.json', JSON.stringify(out, null, 1))
const { gzipSync } = await import('node:zlib')
const b64 = gzipSync(JSON.stringify(out)).toString('base64')
for (let k = 0; k < b64.length; k += 8000) console.log('B64:' + b64.slice(k, k + 8000))
for (const r of out) console.log(r.id.padEnd(22), r.results.map((x) => x.error ? `ERR ${x.error}` : `${x.status} ${x.looks} ${x.bytes}b items=${x.items}`).join(' | '))
