import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import type { RendererApi } from '../../src/shared/ipc'
import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'

/**
 * Visual tour of the main screens in light ("Paper") and dark ("Mono"), with
 * seeded results. Runs only with JF_SCREENSHOTS=<folder>; it saves one PNG per
 * screen and theme for design review.
 */
const out = process.env.JF_SCREENSHOTS
test.skip(!out, 'set JF_SCREENSHOTS to run the visual tour')

const launch = (dir: string): Promise<ElectronApplication> =>
  electron.launch({
    args: [join(__dirname, '../..'), ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: {
      ...process.env,
      JF_USER_DATA: dir,
      JF_DB_PATH: join(dir, 'test.db'),
      JF_DISABLE_LATEX: '1'
    }
  })

const JOBS: [string, string, string, string, string, number, string, string, string][] = [
  [
    'Backend Engineer (Node.js)',
    'Northwind Labs',
    'IT',
    'Milan',
    'hybrid',
    91,
    'auto',
    'greenhouse',
    '€42–50k / year'
  ],
  ['Full-stack Developer', 'Brightpath', 'IT', 'Rome', 'remote', 78, 'assisted', 'unknown', ''],
  [
    'Junior Software Engineer',
    'Orbital Data',
    'IT',
    'Turin',
    'onsite',
    62,
    'manual',
    'unknown',
    '€30–34k / year'
  ],
  [
    'Customer Support Specialist (FR/EN)',
    'Lumen Travel',
    'FR',
    'Paris',
    'remote',
    74,
    'auto',
    'lever',
    ''
  ],
  [
    'Frontend Developer (React)',
    'Kestrel Studio',
    'FR',
    'Lyon',
    'hybrid',
    58,
    'manual',
    'unknown',
    ''
  ]
]

test('screens in light and dark', async () => {
  test.setTimeout(120_000)
  const dir = mkdtempSync(join(tmpdir(), 'jf-looks-'))
  let app = await launch(dir)
  await (await app.firstWindow()).waitForLoadState()
  await app.close()

  const db = new Database(join(dir, 'test.db'))
  db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('app', ?)`).run(
    JSON.stringify({ onboardingDone: true, theme: 'light', tourDone: true })
  )
  db.prepare(`INSERT INTO job_target (label, keywords) VALUES ('Software engineer', '[]')`).run()
  const run = db.prepare(`INSERT INTO search_run (filters, status) VALUES (?, 'done')`).run(
    JSON.stringify({
      targetIds: [1],
      countries: ['IT', 'FR'],
      workModes: ['remote', 'hybrid'],
      employmentTypes: [],
      postedWithin: '7d',
      includeKeywords: [],
      excludeKeywords: [],
      languages: ['en', 'fr'],
      maxExperience: 2
    })
  )
  const insJob = db.prepare(
    `INSERT INTO job (fingerprint, alt_key, source_id, source_job_id, url, apply_url, company, title, country, city, work_mode, employment_type, posted_at, salary_text, description, ats_type, apply_mode, last_run_id)
     VALUES (?, ?, 'eures', ?, ?, '', ?, ?, ?, ?, ?, 'full_time', ?, ?, 'Example ad text.', ?, ?, ?)`
  )
  const insScore = db.prepare(
    `INSERT INTO job_score (job_id, target_id, prompt_version, score, grade, reasons, eligible, model) VALUES (?, 1, 'rank-v2', ?, ?, ?, 1, 'fake')`
  )
  JOBS.forEach(([title, company, country, city, mode, score, apply, ats, salary], i) => {
    const r = insJob.run(
      `f${i}`,
      `a${i}`,
      `j${i}`,
      `https://example.com/${i}`,
      company,
      title,
      country,
      city,
      mode,
      Math.floor(Date.now() / 1000) - i * 86_400,
      salary,
      ats,
      apply,
      run.lastInsertRowid
    )
    const grade = score >= 85 ? 'A' : score >= 70 ? 'B' : score >= 50 ? 'C' : 'D'
    insScore.run(
      r.lastInsertRowid,
      score,
      grade,
      JSON.stringify({
        fit: 'Node.js and PostgreSQL match.',
        gaps: 'No Kubernetes.',
        redFlags: '',
        facts: {
          workMode: mode,
          contract: 'full_time',
          minYears: 2,
          languages: ['en'],
          openToMe: i === 1 ? 'unclear' : 'yes',
          openToMeWhy: i === 1 ? 'The ad does not say which countries it hires in.' : '',
          closed: false
        }
      })
    )
  })
  db.close()

  app = await launch(dir)
  const page = await app.firstWindow()
  await page.setViewportSize({ width: 1360, height: 860 })
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate(
      (t) => (window as unknown as { api: RendererApi }).api.invoke('settings:save', { theme: t }),
      theme
    )
    await page.reload()
    for (const nav of ['results', 'search', 'profile', 'settings']) {
      await page.getByTestId(`nav-${nav}`).click()
      await page.waitForTimeout(400)
      await page.screenshot({ path: join(out!, `${theme}-${nav}.png`) })
    }
  }
  await expect(page.getByTestId('titlebar')).toBeVisible()
  await app.close()
  rmSync(dir, { recursive: true, force: true })
})
