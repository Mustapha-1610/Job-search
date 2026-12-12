import { app } from 'electron'
import electronUpdater from 'electron-updater'
import type { UpdateStatus } from '@shared/types'

/**
 * Auto-update from the project's GitHub Releases (electron-updater). Runs only in
 * packaged builds. Windows installs updates on quit. macOS can only install
 * signed builds, so until Phase 11 signing it reports the new version and links
 * to the download.
 */
export class Updater {
  private status: UpdateStatus = { state: 'idle', version: app.getVersion() }
  private started = false

  getStatus(): UpdateStatus {
    return { ...this.status }
  }

  private get updater() {
    return electronUpdater.autoUpdater
  }

  start(auto: boolean): void {
    if (!app.isPackaged || this.started) return
    this.started = true
    const u = this.updater
    u.autoDownload = process.platform !== 'darwin'
    u.autoInstallOnAppQuit = true
    u.on('checking-for-update', () => (this.status = { ...this.status, state: 'checking' }))
    u.on('update-not-available', () => (this.status = { ...this.status, state: 'upToDate' }))
    u.on(
      'update-available',
      (i) => (this.status = { ...this.status, state: 'available', next: i.version })
    )
    u.on(
      'download-progress',
      (p) =>
        (this.status = { ...this.status, state: 'downloading', percent: Math.round(p.percent) })
    )
    u.on(
      'update-downloaded',
      (i) => (this.status = { ...this.status, state: 'ready', next: i.version })
    )
    u.on(
      'error',
      (err) =>
        (this.status = { ...this.status, state: 'error', message: String(err?.message ?? err) })
    )
    if (auto) void this.check()
  }

  async check(): Promise<UpdateStatus> {
    if (!app.isPackaged) return (this.status = { ...this.status, state: 'devBuild' })
    if (!this.started) this.start(false)
    try {
      await this.updater.checkForUpdates()
    } catch (err) {
      this.status = {
        ...this.status,
        state: 'error',
        message: err instanceof Error ? err.message : String(err)
      }
    }
    return this.getStatus()
  }

  install(): void {
    if (this.status.state === 'ready') this.updater.quitAndInstall()
  }
}
