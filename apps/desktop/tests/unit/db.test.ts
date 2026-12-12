import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { databaseHealth, openDatabase } from '../../src/main/db/client'
import { settings } from '../../src/main/db/schema'

const migrationsFolder = join(__dirname, '../../drizzle')

describe('database', () => {
  it('applies migrations and creates the settings table', () => {
    const db = openDatabase({ filename: ':memory:', migrationsFolder })
    const health = databaseHealth(db)
    expect(health.ok).toBe(true)
    expect(health.tables).toContain('settings')
    expect(health.appliedMigrations).toBeGreaterThanOrEqual(1)
    db.$client.close()
  })

  it('reads and writes settings', () => {
    const db = openDatabase({ filename: ':memory:', migrationsFolder })
    db.insert(settings).values({ key: 'ui_language', value: 'fr' }).run()
    const row = db.select().from(settings).get()
    expect(row?.value).toBe('fr')
    db.$client.close()
  })

  it('is idempotent when migrations run twice', () => {
    const db = openDatabase({ filename: ':memory:', migrationsFolder })
    expect(() => openDatabase({ filename: ':memory:', migrationsFolder })).not.toThrow()
    db.$client.close()
  })
})
