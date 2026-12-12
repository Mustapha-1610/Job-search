import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  // One Electron app at a time: parallel launches on the 4-core Windows runner
  // time out with "Process failed to launch".
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? 'github' : 'list'
})
