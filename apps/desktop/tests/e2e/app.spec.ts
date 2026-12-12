import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, expect, test } from '@playwright/test'

test('app launches, talks to the main process and opens the database', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'jf-e2e-'))
  const app = await electron.launch({
    args: [join(__dirname, '../..'), ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, JF_DB_PATH: join(dir, 'test.db') }
  })
  try {
    const window = await app.firstWindow()
    await expect(window).toHaveTitle('Job Finder')
    await expect(window.getByTestId('ping-reply')).toHaveText('pong: hello')
    await expect(window.getByTestId('db-tables')).toContainText('settings')
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
