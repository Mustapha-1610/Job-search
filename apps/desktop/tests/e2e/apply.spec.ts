import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page
} from '@playwright/test'
import type { ApplicationWithJob } from '../../src/shared/types'
import type { RendererApi } from '../../src/shared/ipc'
import { startFakeLlm } from './fake-llm'

/**
 * Phase 8 acceptance: recorded Greenhouse and Lever forms are filled and
 * submitted with review on and off; a letter that fails the fact guard is held
 * for review; a blocked Auto apply falls back with a visible reason.
 * The forms are served locally (JF_ATS_FIXTURES); nothing reaches a real site.
 */
let app: ElectronApplication
let page: Page
let dir: string
let forms: string
let llm: Awaited<ReturnType<typeof startFakeLlm>>

const CV = `Alex Martin
alex@example.com
PROFILE
Customer support agent handling email and chat in English and French.
EXPERIENCE
Customer Support Agent, Example Support Co
Handle customer support by email and chat in Zendesk.
Write help articles and send bug reports to engineers.
SKILLS
Customer support, Zendesk, TypeScript, React, English, French`

test.describe.configure({ mode: 'serial' })

async function ipc<T>(channel: string, arg?: unknown): Promise<T> {
  return page.evaluate(
    async ([c, a]) => {
      const api = (window as unknown as { api: RendererApi }).api
      const res = await (
        api.invoke as (
          c: string,
          a?: unknown
        ) => Promise<{ ok: boolean; data?: unknown; error?: string }>
      )(c, a)
      if (!res.ok) throw new Error(res.error)
      return res.data
    },
    [channel, arg] as const
  ) as Promise<T>
}

async function waitForApp(
  jobId: number,
  done: (a: ApplicationWithJob) => boolean
): Promise<ApplicationWithJob> {
  for (let i = 0; i < 120; i++) {
    const list = await ipc<ApplicationWithJob[]>('apply:list')
    const a = list.find((x) => x.jobId === jobId)
    if (a && done(a)) return a
    await page.waitForTimeout(500)
  }
  throw new Error(`application for job ${jobId} did not finish`)
}

async function applyTo(url: string, title: string, company: string): Promise<number> {
  const { jobId } = await ipc<{ jobId: number }>('jobs:addByUrl', {
    url,
    title,
    company,
    description: `${title} at ${company}. Help customers by email and chat.`
  })
  await ipc('apply:start', { jobIds: [jobId], allowDuplicate: false })
  return jobId
}

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'jf-apply-'))
  forms = join(dir, 'forms')
  cpSync(join(__dirname, '../fixtures/ats'), forms, { recursive: true })
  llm = await startFakeLlm()
  app = await electron.launch({
    args: [join(__dirname, '../..'), ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: {
      ...process.env,
      JF_USER_DATA: join(dir, 'profile'),
      JF_DB_PATH: join(dir, 'test.db'),
      JF_DISABLE_LATEX: '1',
      JF_ATS_FIXTURES: forms
    }
  })
  page = await app.firstWindow()
  await expect(page.getByRole('heading', { name: 'Welcome to Job Finder' })).toBeVisible()
  await ipc('ai:saveConfig', {
    ai: {
      provider: 'custom',
      model: 'fake-model',
      baseUrl: llm.url,
      tier: 'small',
      temperature: 0.3
    },
    apiKey: null
  })
  const profile = await ipc<Record<string, unknown>>('profile:get')
  await ipc('profile:save', {
    ...profile,
    firstName: 'Alex',
    lastName: 'Martin',
    email: 'alex@example.com',
    phone: '+39 000 000 0000',
    links: [{ label: 'LinkedIn', url: 'https://www.linkedin.com/in/alex-martin-example' }]
  })
  const cv = await ipc<{ id: number }>('cv:importText', { label: 'Support CV', text: CV })
  await ipc('targets:save', {
    label: 'Customer support',
    keywords: ['support'],
    excludeKeywords: [],
    cvId: cv.id
  })
  await ipc('settings:save', { onboardingDone: true, tourDone: true })
  await page.reload()
})

test.afterAll(async () => {
  await app?.close()
  llm?.server.close()
  rmSync(dir, { recursive: true, force: true })
})

test('Greenhouse with review on: waits for approval, then fills and submits', async () => {
  await page.getByTestId('nav-sources').click()
  await page.getByRole('button', { name: 'Add a job' }).click()
  await page.getByLabel('Job link').fill('https://boards.greenhouse.io/acmerobotics/jobs/123')
  await page.getByLabel('Job title').fill('Support Engineer')
  await page.getByLabel('Company', { exact: true }).fill('Acme Robotics')
  await page
    .getByLabel(/^Job description/)
    .fill('Support Engineer at Acme Robotics. Help customers by email and chat.')
  await page.getByRole('button', { name: 'Prepare application' }).click()
  await expect(page.getByText('Needs review').first()).toBeVisible({ timeout: 45_000 })
  await expect(page.getByText('Auto', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('All checks passed. Read it over, then approve.')).toBeVisible()
  expect(existsSync(join(forms, 'submitted-boards.greenhouse.io.json'))).toBe(false)

  await page.getByRole('button', { name: 'Approve and send' }).click()
  await expect(page.getByText(/^Sent on /)).toBeVisible({ timeout: 45_000 })
  const sent = JSON.parse(
    readFileSync(join(forms, 'submitted-boards.greenhouse.io.json'), 'utf8')
  ) as Record<string, string>
  expect(sent['job_application[first_name]']).toBe('Alex')
  expect(sent['job_application[last_name]']).toBe('Martin')
  expect(sent['job_application[email]']).toBe('alex@example.com')
  expect(sent['job_application[answers_attributes][0][text_value]']).toContain('linkedin.com/in/')
  expect(sent['job_application[cover_letter_text]']).toContain('Acme Robotics')
  expect(sent.resume).toMatch(/\.pdf$/)
  const list = await ipc<ApplicationWithJob[]>('apply:list')
  expect(list[0]?.screenshotPath).toMatch(/confirmation\.png$/)
})

test('a second Apply on the same job is blocked', async () => {
  const list = await ipc<ApplicationWithJob[]>('apply:list')
  const res = await ipc<{ queued: number[]; skipped: { reason: string }[] }>('apply:start', {
    jobIds: [list[0]!.jobId],
    allowDuplicate: false
  })
  expect(res.queued).toHaveLength(0)
  expect(res.skipped[0]?.reason).toBe('alreadyApplied')
})

test('Lever with review off: sends on its own when every check passes', async () => {
  await ipc('settings:save', { reviewBeforeSend: false })
  const jobId = await applyTo(
    'https://jobs.lever.co/globex/1f2e3d4c-0000-4000-8000-000000000001',
    'Customer Success Associate',
    'Globex'
  )
  const a = await waitForApp(
    jobId,
    (x) =>
      ['submitted', 'needs_review', 'failed'].includes(x.status) || x.error.startsWith('fallback')
  )
  expect(a.checks.filter((c) => !c.ok)).toEqual([])
  expect(a.status).toBe('submitted')
  const sent = JSON.parse(
    readFileSync(join(forms, 'submitted-jobs.lever.co.json'), 'utf8')
  ) as Record<string, string>
  expect(sent.name).toBe('Alex Martin')
  expect(sent.email).toBe('alex@example.com')
  expect(sent['urls[LinkedIn]']).toContain('linkedin.com/in/')
  expect(sent.comments).toContain('Globex')
})

test('review off: a letter that fails the fact guard is held for review', async () => {
  const jobId = await applyTo(
    'https://boards.greenhouse.io/initech/jobs/9',
    'Support Engineer',
    'Initech'
  )
  const a = await waitForApp(jobId, (x) => x.status !== 'draft' && x.status !== 'generating')
  expect(a.status).toBe('needs_review')
  expect(a.checks.find((c) => c.id === 'letterFacts')?.ok).toBe(false)
})

test('a blocked Auto apply falls back with a visible reason', async () => {
  const profile = await ipc<Record<string, unknown>>('profile:get')
  await ipc('profile:save', { ...profile, links: [] })
  const jobId = await applyTo(
    'https://boards.greenhouse.io/hooli/jobs/77',
    'Support Engineer',
    'Hooli'
  )
  const a = await waitForApp(jobId, (x) => x.error.startsWith('fallback'))
  expect(a.status).toBe('submitting')
  expect(a.error).toMatch(/^fallback:required/)
  await page.getByTestId('nav-applications').click()
  await page.getByText('Hooli').first().click()
  await expect(
    page.getByText(/Could not send automatically \(some required fields need you\)/)
  ).toBeVisible()
})
