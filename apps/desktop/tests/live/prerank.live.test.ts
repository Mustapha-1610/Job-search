import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'vitest'
import type { JobTarget } from '@shared/types'
import { cosineSimilarity, createEmbedder, thresholdFor } from '../../src/main/ai/embed'
import { builtInConnectors, createContext } from '../../src/main/connectors/registry'
import type { NormalizedJob } from '../../src/main/connectors/types'
import { contentToText } from '../../src/main/cv/latex'
import { importCv } from '../../src/main/cv/import'
import { plausibleForTarget } from '../../src/main/search/keywords'
import { buildQuery } from '../../src/main/search/service'

/**
 * Calibration, not pass/fail: embeds the two fixture CVs and a few hundred real
 * remote jobs with a local Ollama embedding model and reports how similarity
 * separates related titles from unrelated ones, per strictness setting.
 * Needs Ollama on 127.0.0.1:11434 with the model pulled. JF_PRERANK=<model>.
 */
const MODEL = process.env.JF_PRERANK ?? ''

const target = (id: number, label: string, cvId: number): JobTarget => ({
  id,
  label,
  keywords: [],
  excludeKeywords: [],
  cvId
})

describe.runIf(MODEL)('embedding pre-rank calibration', () => {
  it(`measures ${MODEL}`, { timeout: 1_800_000 }, async () => {
    const embedder = createEmbedder(
      { provider: 'ollama', model: 'x', baseUrl: '', tier: 'small', temperature: 0 },
      null,
      MODEL
    )!
    const fixtures = join(__dirname, '../fixtures/cv')
    const cvs = {
      swe: await importCv(readFileSync(join(fixtures, 'swe.tex')), 'swe.tex'),
      support: await importCv(readFileSync(join(fixtures, 'support.tex')), 'support.tex')
    }
    const targets = [
      { t: target(1, 'Software engineer', 1), cv: cvs.swe },
      { t: target(2, 'Customer support agent', 2), cv: cvs.support }
    ]
    // A broad pool: every remote job of the last 30 days, no keyword filter.
    const q = buildQuery(
      {
        targetIds: [],
        countries: ['REMOTE'],
        workModes: [],
        employmentTypes: [],
        postedWithin: '30d',
        includeKeywords: [],
        excludeKeywords: []
      },
      []
    )
    const jobs: NormalizedJob[] = []
    for (const c of builtInConnectors(() => []).filter((c) => c.kind === 'remote_feed')) {
      try {
        for await (const j of c.search(
          q,
          createContext(AbortSignal.timeout(300_000), () => {})
        ))
          jobs.push(j)
      } catch (err) {
        console.warn(c.id, err)
      }
    }
    const lines = [`# Pre-rank calibration: ${MODEL}`, '', `${jobs.length} jobs`, '']
    const started = Date.now()
    const jv = await embedder.embed(
      jobs.map((j) => `${j.title}\n${j.company}\n${j.description.slice(0, 1500)}`)
    )
    lines.push(`Embedding ${jobs.length} jobs took ${Date.now() - started} ms on the CI CPU`, '')
    for (const { t, cv } of targets) {
      const [tv] = await embedder.embed([
        [t.label, contentToText(cv.content).slice(0, 3000)].join('\n')
      ])
      const sims = jobs.map((j, i) => ({
        rel: plausibleForTarget(t, j.title),
        sim: cosineSimilarity(tv!, jv[i]!),
        title: j.title
      }))
      const rel = sims
        .filter((s) => s.rel)
        .map((s) => s.sim)
        .sort((a, b) => a - b)
      const un = sims
        .filter((s) => !s.rel)
        .map((s) => s.sim)
        .sort((a, b) => a - b)
      const pct = (a: number[], p: number): string =>
        a.length ? a[Math.floor((a.length - 1) * p)]!.toFixed(3) : '-'
      lines.push(`## ${t.label}`, '')
      lines.push(
        `related titles (${rel.length}): p5 ${pct(rel, 0.05)} p25 ${pct(rel, 0.25)} p50 ${pct(rel, 0.5)} p75 ${pct(rel, 0.75)}`
      )
      lines.push(
        `other titles (${un.length}): p50 ${pct(un, 0.5)} p75 ${pct(un, 0.75)} p90 ${pct(un, 0.9)} p95 ${pct(un, 0.95)}`,
        ''
      )
      lines.push('| strictness | threshold | related kept | other kept |', '|---|---|---|---|')
      for (const st of [0, 25, 40, 50, 60, 75, 100]) {
        const th = thresholdFor(st)
        lines.push(
          `| ${st} | ${th.toFixed(3)} | ${rel.filter((x) => x >= th).length}/${rel.length} | ${un.filter((x) => x >= th).length}/${un.length} |`
        )
      }
      const top = [...sims].sort((a, b) => b.sim - a.sim)
      lines.push('', 'Top 10:', ...top.slice(0, 10).map((s) => `- ${s.sim.toFixed(3)} ${s.title}`))
      lines.push(
        '',
        'Lowest related:',
        ...sims
          .filter((s) => s.rel)
          .sort((a, b) => a.sim - b.sim)
          .slice(0, 5)
          .map((s) => `- ${s.sim.toFixed(3)} ${s.title}`),
        ''
      )
    }
    writeFileSync('prerank.md', lines.join('\n'))
    console.log(lines.join('\n'))
  })
})
