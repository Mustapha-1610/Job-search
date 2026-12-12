import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import axe from 'axe-core'
import Database from 'better-sqlite3'
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page
} from '@playwright/test'

/**
 * Spec "done when" checks that need the real app:
 * - Phase 1: light and dark pass WCAG AA colour contrast on the main screens.
 * - Phase 2: an API key is never written to disk in plain text.
 * - Phase 7: switching country tabs is instant with 500 jobs.
 */
test.describe.configure({ mode: 'serial' })

let app: ElectronApplication
let page: Page
let dir: string
let closed = false

const launch = (): Promise<ElectronApplication> =>
  electron.launch({
    args: [join(__dirname, '../..'), ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: {
      ...process.env,
      JF_USER_DATA: dir,
      JF_DB_PATH: join(dir, 'test.db'),
      JF_DISABLE_LATEX: '1'
    }
  })

type LooseApi = { invoke: (c: string, a?: unknown) => Promise<{ ok: boolean; data?: unknown }> }
const ipc = (channel: string, arg?: unknown): Promise<{ ok: boolean; data?: unknown }> =>
  page.evaluate(([c, a]) => (window as unknown as { api: LooseApi }).api.invoke(c, a), [
    channel,
    arg
  ] as const)

const COUNTRIES = ['IT', 'FR', 'DE', 'ES', 'NL']

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'jf-quality-'))
  app = await launch()
  await (await app.firstWindow()).waitForLoadState()
  await app.close()
  const db = new Database(join(dir, 'test.db'))
  db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('app', ?)`).run(
    JSON.stringify({ onboardingDone: true, tourDone: true, theme: 'light' })
  )
  db.prepare(`INSERT INTO job_target (label, keywords) VALUES ('Software engineer', '[]')`).run()
  const run = db
    .prepare(`INSERT INTO search_run (filters, status) VALUES ('{}', 'done')`)
    .run().lastInsertRowid
  const job = db.prepare(
    `INSERT INTO job (fingerprint, alt_key, source_id, source_job_id, url, apply_url, company, title, country, city, work_mode, description, apply_mode, last_run_id)
     VALUES (?, ?, 'eures', ?, ?, '', ?, ?, ?, 'City', 'hybrid', 'Ad text.', ?, ?)`
  )
  const score = db.prepare(
    `INSERT INTO job_score (job_id, target_id, prompt_version, score, grade, reasons, eligible) VALUES (?, 1, 'rank-v1', ?, ?, '{"fit":"Good match.","gaps":"","redFlags":""}', 1)`
  )
  const modes = ['auto', 'assisted', 'manual']
  db.transaction(() => {
    for (let i = 0; i < 500; i++) {
      const s = 50 + (i % 50)
      const id = job.run(
        `f${i}`,
        `a${i}`,
        `j${i}`,
        `https://example.com/${i}`,
        `Company ${i}`,
        `Software Engineer ${i}`,
        COUNTRIES[i % COUNTRIES.length],
        modes[i % 3],
        run
      ).lastInsertRowid
      score.run(id, s, s >= 85 ? 'A' : s >= 70 ? 'B' : 'C')
    }
  })()
  db.close()
  app = await launch()
  page = await app.firstWindow()
  await page.setViewportSize({ width: 1360, height: 860 })
})

test.afterAll(async () => {
  if (!closed) await app?.close()
  rmSync(dir, { recursive: true, force: true })
})

for (const theme of ['light', 'dark'] as const) {
  test(`${theme} look passes WCAG AA contrast`, async () => {
    await ipc('settings:save', { theme })
    await page.reload()
    for (const nav of ['results', 'search', 'sources', 'profile', 'settings', 'applications']) {
      await page.getByTestId(`nav-${nav}`).click()
      // Measure final colours, not a button mid-fade from its disabled shade.
      await page.addStyleTag({ content: '*,*::before,*::after{transition:none!important}' })
      await page.waitForTimeout(300)
      // Electron can't open the extra page AxeBuilder needs; run axe-core in place.
      await page.evaluate(axe.source)
      const result = await page.evaluate(() =>
        (window as unknown as { axe: typeof axe }).axe.run(document, {
          runOnly: { type: 'rule', values: ['color-contrast'] }
        })
      )
      const issues = result.violations.flatMap((v) =>
        v.nodes.map(
          (n) => `${nav}: ${n.target.join(' ')} ${n.failureSummary?.split('\n')[1] ?? ''}`
        )
      )
      expect(issues, issues.join('\n')).toEqual([])
    }
  })
}

test('switching country tabs is instant with 500 jobs', async () => {
  await page.getByTestId('nav-results').click()
  await expect(page.getByRole('tab', { name: /^All/ })).toBeVisible()
  for (const name of ['Italy', 'France', 'Germany', 'Spain', 'Netherlands']) {
    const tab = page.getByRole('tab', { name: new RegExp(`^${name}`) })
    const start = Date.now()
    await tab.click()
    await expect(tab).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByText(/Software Engineer \d+/).first()).toBeVisible()
    expect(Date.now() - start, `${name} tab`).toBeLessThan(500)
  }
})

test('an API key is never stored in plain text', async () => {
  const secret = 'sk-test-PLAINTEXT-CANARY-123456'
  const saved = await ipc('ai:saveConfig', {
    ai: {
      provider: 'openai',
      model: 'gpt-test',
      baseUrl: 'https://api.openai.com/v1',
      tier: 'large',
      temperature: 0.3
    },
    apiKey: secret
  })
  // Without an OS keychain (headless Linux CI) the app refuses to store the key
  // rather than fall back to plain text; either way the key must not be on disk.
  if (saved.ok) expect((await ipc('ai:hasKey', 'openai')).data).toBe(true)
  else expect(JSON.stringify(saved)).toMatch(/[Ss]ecure storage/)
  // Quit first: everything is flushed to disk, and Windows releases its file locks.
  await app.close()
  closed = true
  const files: string[] = []
  const walk = (d: string): void => {
    for (const f of readdirSync(d)) {
      const p = join(d, f)
      if (statSync(p).isDirectory()) walk(p)
      else files.push(p)
    }
  }
  walk(dir)
  for (const f of files) {
    expect(readFileSync(f).includes(Buffer.from(secret)), f).toBe(false)
  }
})
