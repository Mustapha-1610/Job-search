import type { ModelOfflineReason } from '@shared/types'

/**
 * Raised when the configured model can't answer until the user does something
 * (start Ollama, install or sign in to Claude) or a plan limit resets.
 */
export class ModelOfflineError extends Error {
  constructor(
    readonly provider: string,
    readonly baseUrl: string,
    readonly reason: ModelOfflineReason,
    /** When a plan limit resets, as ISO text, if known. */
    readonly resetsAt: string | null = null
  ) {
    super(OFFLINE_TEXT[reason](provider, baseUrl, resetsAt))
    this.name = 'ModelOfflineError'
  }
}

/** Plain messages for logs and source errors; the UI has its own translated text. */
const OFFLINE_TEXT: Record<
  ModelOfflineReason,
  (provider: string, baseUrl: string, resetsAt: string | null) => string
> = {
  notInstalled: (p, u) => `${p} is not running at ${u}`,
  noAnswer: (p, u) => `${p} is not running at ${u}`,
  notStartable: (p, u) => `${p} is not running at ${u}`,
  claudeMissing: () => 'Claude Code is not installed on this computer',
  signedOut: () => 'Claude Code is not signed in',
  planLimit: (_p, _u, at) =>
    `Your Claude plan limit is reached${at ? ` until ${at.slice(0, 16).replace('T', ' ')} UTC` : ''}`
}
