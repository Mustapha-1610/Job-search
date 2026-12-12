import type { IpcHandlers } from './router'
import type { AppDatabase } from '../db/client'
import { databaseHealth } from '../db/client'

export interface HandlerContext {
  appName: string
  appVersion: string
  db: AppDatabase
}

export function createHandlers(ctx: HandlerContext): IpcHandlers {
  return {
    'app:ping': ({ message }) => ({
      reply: `pong: ${message}`,
      receivedAt: new Date().toISOString()
    }),
    'app:info': () => ({
      name: ctx.appName,
      version: ctx.appVersion,
      platform: process.platform
    }),
    'db:health': () => databaseHealth(ctx.db)
  }
}
