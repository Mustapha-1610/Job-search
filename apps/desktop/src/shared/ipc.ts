import { z } from 'zod'

/**
 * Single source of truth for every IPC channel between the renderer (UI) and
 * the main process. Each channel declares a Zod schema for its request and the
 * TypeScript type of its response. The main process validates every request,
 * because the renderer is treated as untrusted.
 */
export const ipcRequestSchemas = {
  'app:ping': z.object({ message: z.string().max(200) }),
  'app:info': z.undefined(),
  'db:health': z.undefined()
} as const

export type IpcChannel = keyof typeof ipcRequestSchemas

export interface IpcResponses {
  'app:ping': { reply: string; receivedAt: string }
  'app:info': { name: string; version: string; platform: string }
  'db:health': { ok: boolean; tables: string[]; appliedMigrations: number }
}

export type IpcRequest<C extends IpcChannel> = z.infer<(typeof ipcRequestSchemas)[C]>
export type IpcResponse<C extends IpcChannel> = IpcResponses[C]

export type IpcResult<C extends IpcChannel> =
  { ok: true; data: IpcResponse<C> } | { ok: false; error: string }

export const IPC_CHANNELS = Object.keys(ipcRequestSchemas) as IpcChannel[]

export function isIpcChannel(value: unknown): value is IpcChannel {
  return typeof value === 'string' && value in ipcRequestSchemas
}

/** Shape of the API that the preload script exposes on `window.api`. */
export interface RendererApi {
  invoke<C extends IpcChannel>(
    channel: C,
    ...args: IpcRequest<C> extends undefined ? [] : [IpcRequest<C>]
  ): Promise<IpcResult<C>>
}
