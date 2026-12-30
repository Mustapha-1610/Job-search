import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page
} from '@playwright/test'
import type { RendererApi } from '../../src/shared/ipc'
import { startFakeLlm } from './fake-llm'

let app: ElectronApplication
let page: Page
let dir: string
let llm: Awaited<ReturnType<typeof startFakeLlm>>

test.describe.configure({ mode: 'serial' })

/** Set JF_SCREENSHOTS=<folder> to save screenshots of the main screens. */
async function shot(name: string): Promise<void> {
  if (process.env.JF_SCREENSHOTS)
    await page.screenshot({ path: join(process.env.JF_SCREENSHOTS, `${name}.png`) })
}

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'jf-e2e-'))
  llm = await startFakeLlm()
  app = await electron.launch({
    args: [join(__dirname, '../..'), ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: {
      ...process.env,
      JF_USER_DATA: dir,
      JF_DB_PATH: join(dir, 'test.db'),
      JF_DISABLE_LATEX: '1'
    }
  })
  page = await app.firstWindow()
})

test.afterAll(async () => {
  await app?.close()
  llm?.server.close()
  rmSync(dir, { recursive: true, force: true })
})

test('first run shows onboarding and connects a model', async () => {
  await expect(page).toHaveTitle('Job Finder')
  await expect(page.getByRole('heading', { name: 'Welcome to Job Finder' })).toBeVisible()
  await page.getByLabel('Provider').selectOption('custom')
  await page.getByLabel('Server address').fill(llm.url)
  await page.getByLabel('Model', { exact: true }).fill('fake-model')
  await page.getByRole('button', { name: 'Save and test' }).click()
  await expect(page.getByText(/Connected\. Reply in/)).toBeVisible()
  await shot('1-onboarding')
  await page.getByRole('button', { name: 'Continue to profile' }).click()
  // The first-run tour opens once; walk through it.
  const tour = page.getByTestId('tour')
  await expect(tour).toBeVisible()
  for (let i = 0; i < 3; i++) await tour.getByRole('button', { name: 'Next' }).click()
  await tour.getByRole('button', { name: 'Set up my profile' }).click()
  await expect(tour).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Profile', exact: true })).toBeVisible()
})

test('profile, CV import and job target', async () => {
  await page.getByLabel('First name').fill('Alex')
  await page.getByLabel('Last name').fill('Martin')
  await page.getByLabel('Email').fill('alex@example.com')
  // Country is picked from a searchable list; the phone gets that country's code.
  await page.getByRole('combobox', { name: 'Country', exact: true }).fill('ital')
  await page.getByRole('option', { name: 'Italy' }).click()
  await page.getByLabel('Phone number').fill('333 123 4567')
  await expect(page.getByRole('combobox', { name: 'Country code' })).toHaveValue('IT +39')
  await page.getByRole('button', { name: 'Save profile' }).click()
  await expect(
    page.getByTestId('page').getByRole('button', { name: 'Saved', exact: true })
  ).toBeVisible()

  await page.getByRole('tab', { name: 'CVs' }).click()
  await page.getByLabel('Name', { exact: true }).fill('Support CV')
  await page.getByRole('button', { name: 'Paste LaTeX' }).click()
  await page
    .locator('textarea')
    .first()
    .fill(readFileSync(join(__dirname, '../fixtures/cv/support.tex'), 'utf8'))
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(page.getByText('Support CV')).toBeVisible()
  await expect(page.getByText('LATEX', { exact: true })).toBeVisible()
  await shot('2-cv')

  await page.getByRole('tab', { name: 'Job targets' }).click()
  await page.getByRole('button', { name: 'New target' }).first().click()
  await page.getByLabel('Name', { exact: true }).fill('customer supp')
  await page.getByRole('option', { name: 'Customer support agent' }).click()
  // Related standard titles can be added with one click.
  await page
    .getByTestId('related-titles')
    .getByRole('button', { name: /Technical support/ })
    .click()
  await expect(page.getByText('Technical support specialist', { exact: true })).toBeVisible()
  await page.getByLabel('CV').selectOption({ label: 'Support CV' })
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Customer support agent', { exact: true })).toBeVisible()
  const profile = await page.evaluate(async () => {
    const r = await (window as unknown as { api: RendererApi }).api.invoke('profile:get')
    return r.ok ? r.data : null
  })
  expect(profile?.country).toBe('Italy')
  expect(profile?.phone).toBe('+39 333 123 4567')
})

test('sources page checks LinkedIn as manual only', async () => {
  await page.getByTestId('nav-sources').click()
  await expect(page.getByText('EURES (European Commission)').first()).toBeVisible()
  await page.getByPlaceholder('https://').fill('https://www.linkedin.com/jobs/')
  await page.getByRole('button', { name: 'Check' }).click()
  await expect(page.getByText('Manual only', { exact: true })).toBeVisible()
  await shot('3-sources')
})

test('a copied results page is imported, graded and marked as applied', async () => {
  await page.getByTestId('nav-external').click()
  // Search only by default: nothing offers to write an application.
  await expect(page.getByRole('button', { name: 'Prepare application' })).toBeHidden()
  await page.getByLabel('Copied page').evaluate((el) => {
    const data = new DataTransfer()
    data.setData('text/plain', 'Remote support intern Globex Paris')
    data.setData(
      'text/html',
      '<ul><li><a href="https://fr.linkedin.com/jobs/view/4012345678?trk=x">Remote support intern</a> Globex, Paris</li></ul>'
    )
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }))
  })
  await page.getByLabel('Copied page').fill('Remote support intern Globex Paris')
  await page.getByRole('button', { name: 'Import jobs' }).click()
  await expect(page.getByText(/1 job found, 1 new/)).toBeVisible()
  await shot('3b-import')
  await page.getByRole('button', { name: 'See results' }).click()
  await expect(page.getByRole('heading', { name: 'Remote support intern' })).toBeVisible()
  await expect(page.getByText('B · 82').first()).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('button', { name: 'Open on LinkedIn' })).toBeVisible()
  await page.getByRole('button', { name: 'Mark as applied' }).click()
  await expect(page.getByRole('button', { name: 'Applied (undo)' })).toBeVisible()
  await shot('3c-results')
  await page.getByRole('button', { name: 'Applied (undo)' }).click()
  await expect(page.getByRole('button', { name: 'Mark as applied' })).toBeVisible()
})

test('a pasted job goes through the writing pipeline to review', async () => {
  await page.getByTestId('nav-settings').click()
  await page.getByRole('switch', { name: /Write and send applications/ }).click()
  await page.getByTestId('nav-external').click()
  await expect(page.getByRole('button', { name: 'Open LinkedIn' })).toBeVisible()
  await page.getByLabel('Job link').fill('https://example.com/jobs/support-engineer')
  await page.getByLabel('Job title').fill('Support Engineer')
  await page.getByLabel('Company', { exact: true }).fill('Acme Robotics')
  await page
    .getByLabel(/^Job description/)
    .fill('We need a support engineer who writes clearly and helps customers in English.')
  await page.getByRole('button', { name: 'Prepare application' }).click()
  await expect(page.getByRole('heading', { name: 'Support Engineer' })).toBeVisible()
  await expect(page.getByText('Needs review').first()).toBeVisible({ timeout: 45_000 })
  await expect(page.locator('textarea').first()).toHaveValue(/Acme Robotics/)
  await expect(page.getByRole('button', { name: 'Approve' })).toBeVisible()
  await shot('4-review')

  // A second apply on the same job is blocked.
  const res = await page.evaluate(async () => {
    const api = (window as unknown as { api: RendererApi }).api
    const list = await api.invoke('apply:list')
    if (!list.ok) return null
    const again = await api.invoke('apply:start', {
      jobIds: [list.data[0]!.jobId],
      allowDuplicate: false
    })
    return again.ok ? again.data : null
  })
  expect(res?.queued).toHaveLength(0)
  expect(res?.skipped[0]?.reason).toBe('alreadyApplied')
})

test('switching to French changes the interface', async () => {
  await page.getByTestId('nav-settings').click()
  await page.getByLabel('Language').selectOption('fr')
  await expect(page.getByTestId('nav-search')).toHaveText('Recherche')
  await expect(page.getByRole('heading', { name: 'Paramètres' })).toBeVisible()
  await page.getByTestId('nav-search').click()
  await shot('5-search-fr')
})
