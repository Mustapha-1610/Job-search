import { join } from 'node:path'
import { app } from 'electron'

export function migrationsFolder(): string {
  return app.isPackaged ? join(process.resourcesPath, 'drizzle') : join(app.getAppPath(), 'drizzle')
}

export function databaseFile(): string {
  // JF_DB_PATH lets end-to-end tests use a throwaway database.
  return process.env.JF_DB_PATH ?? join(app.getPath('userData'), 'job-finder.db')
}
