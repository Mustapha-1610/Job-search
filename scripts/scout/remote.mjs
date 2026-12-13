// Temporary: checks which sources accept a server-side remote filter.
const UA = { 'user-agent': 'JobFinder/0.2 (+https://github.com/Mustapha-1610/Job-search)', accept: 'application/json, */*' }
const tests = [
  ['arbeitnow', 'https://www.arbeitnow.com/api/job-board-api'],
  ['arbeitnow-remote', 'https://www.arbeitnow.com/api/job-board-api?remote=true'],
  ['freework', 'https://www.free-work.com/api/job_postings?page=1&itemsPerPage=30&searchKeywords=developpeur'],
  ['freework-rm[]', 'https://www.free-work.com/api/job_postings?page=1&itemsPerPage=30&searchKeywords=developpeur&remoteMode[]=full'],
  ['freework-rm', 'https://www.free-work.com/api/job_postings?page=1&itemsPerPage=30&searchKeywords=developpeur&remoteMode=full'],
  ['getonbrd', 'https://www.getonbrd.com/api/v0/search/jobs?query=developer&per_page=30'],
  ['getonbrd-remote', 'https://www.getonbrd.com/api/v0/search/jobs?query=developer&per_page=30&remote=true'],
  ['trampos', 'https://trampos.co/api/v2/opportunities?page=1'],
  ['trampos-ho', 'https://trampos.co/api/v2/opportunities?page=1&ho=true'],
  ['trampos-home', 'https://trampos.co/api/v2/opportunities?page=1&home_office=true'],
  ['manfred', 'https://www.getmanfred.com/api/v2/public/offers?lang=EN&onlyActive=true'],
  ['jobbank', 'https://www.jobbank.gc.ca/jobsearch/feed/jobSearchRSSfeed?searchstring=developer&sort=D'],
  ['jobbank-remote', 'https://www.jobbank.gc.ca/jobsearch/feed/jobSearchRSSfeed?searchstring=developer&sort=D&fwfh=1'],
  ['nhs', 'https://www.jobs.nhs.uk/api/v1/search_xml?keyword=developer'],
  ['nhs-remote', 'https://www.jobs.nhs.uk/api/v1/search_xml?keyword=developer&workingPattern=home-or-remote-working'],
  ['eures-codes', 'https://europa.eu/eures/api/jv-searchengine/public/codelist/otherBenefits?lang=en'],
  ['nav', 'https://pam-stilling-feed.nav.no/api/v1/feed'],
]
const out = []
for (const [id, url] of tests) {
  try {
    const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(30000) })
    const t = await r.text()
    const remoteHits = (t.match(/remote|home.?office|t[ée]l[ée]travail|remoto|full/gi) || []).length
    let count = ''
    try { const j = JSON.parse(t); const arr = j.data ?? j['hydra:member'] ?? j.opportunities ?? j.content ?? j.items ?? j; count = Array.isArray(arr) ? arr.length : JSON.stringify(Object.keys(j)).slice(0, 200); if (j['hydra:totalItems'] !== undefined) count += ' total=' + j['hydra:totalItems']; if (j.meta) count += ' meta=' + JSON.stringify(j.meta).slice(0, 200) } catch { count = 'items=' + (t.match(/<item>|<vacancyDetails>/g) || []).length }
    const sample = id.includes('freework') ? JSON.stringify((JSON.parse(t)['hydra:member'] || []).map((x) => x.remoteMode)) : id.includes('trampos') ? JSON.stringify((JSON.parse(t).opportunities || []).slice(0, 10).map((x) => Object.keys(x).filter((k) => /home|remote/i.test(k)).map((k) => k + '=' + x[k]))) : id.includes('getonbrd') ? JSON.stringify((JSON.parse(t).data || []).map((x) => x.attributes?.remote_modality ?? x.attributes?.remote)) : id.includes('arbeitnow') ? JSON.stringify((JSON.parse(t).data || []).map((x) => x.remote)) : id === 'eures-codes' ? t.slice(0, 1500) : id === 'nav' ? t.slice(0, 600) : ''
    out.push(`${id} ${r.status} ${t.length}b count=${count} remoteHits=${remoteHits} ${sample.slice(0, 1500)}`)
  } catch (e) { out.push(`${id} ERR ${e}`) }
}
console.log(out.join('\n'))
