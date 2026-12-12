import Database from 'better-sqlite3'
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import * as schema from './schema'

export type AppDatabase = BetterSQLite3Database<typeof schema> & { $client: Database.Database }

export interface OpenDatabaseOptions {
  /** File path, or ':memory:' for tests. */
  filename: string
  /** Folder that holds the drizzle-kit migrations. */
  migrationsFolder: string
}

export function openDatabase({ filename, migrationsFolder }: OpenDatabaseOptions): AppDatabase {
  const sqlite = new Database(filename)
  sqlite.pragma('journal_mode = WAL')
  sqlite.pragma('foreign_keys = ON')
  const db = drizzle(sqlite, { schema }) as AppDatabase
  migrate(db, { migrationsFolder })
  return db
}

export function databaseHealth(db: AppDatabase): {
  ok: boolean
  tables: string[]
  appliedMigrations: number
} {
  const client = db.$client
  const tables = client
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '__drizzle%' ORDER BY name"
    )
    .all()
    .map((row) => (row as { name: string }).name)
  const migrations = client.prepare('SELECT COUNT(*) AS n FROM __drizzle_migrations').get() as {
    n: number
  }
  return { ok: client.open, tables, appliedMigrations: migrations.n }
}
