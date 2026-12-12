import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, safeStorage } from 'electron'

/**
 * API keys are encrypted with the OS keychain (safeStorage: Keychain on macOS,
 * DPAPI on Windows, libsecret on Linux) and never stored in the database.
 */
const file = (): string => join(app.getPath('userData'), 'secrets.bin')

function readAll(): Record<string, string> {
  if (!existsSync(file()) || !safeStorage.isEncryptionAvailable()) return {}
  try {
    return JSON.parse(safeStorage.decryptString(readFileSync(file()))) as Record<string, string>
  } catch {
    return {}
  }
}

export function getSecret(name: string): string | null {
  return readAll()[name] ?? null
}

export function setSecret(name: string, value: string | null): void {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error(
      'Secure storage is not available on this system, so the key cannot be saved safely.'
    )
  }
  const all = readAll()
  if (value) all[name] = value
  else delete all[name]
  writeFileSync(file(), safeStorage.encryptString(JSON.stringify(all)))
}

export function hasSecret(name: string): boolean {
  return !!getSecret(name)
}
