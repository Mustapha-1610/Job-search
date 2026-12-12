import {
  ipcRequestSchemas,
  isIpcChannel,
  type IpcChannel,
  type IpcRequest,
  type IpcResponse,
  type IpcResult
} from '@shared/ipc'

export type IpcHandlers = {
  [C in IpcChannel]: (request: IpcRequest<C>) => Promise<IpcResponse<C>> | IpcResponse<C>
}

/**
 * Validates an incoming request and runs its handler. Kept free of Electron
 * imports so it can be unit tested in plain Node.
 */
export async function dispatch(
  handlers: Partial<IpcHandlers>,
  channel: unknown,
  payload: unknown
): Promise<IpcResult<IpcChannel>> {
  if (!isIpcChannel(channel)) {
    return { ok: false, error: `Unknown channel: ${String(channel)}` }
  }
  const parsed = ipcRequestSchemas[channel].safeParse(payload)
  if (!parsed.success) {
    return { ok: false, error: `Invalid request for ${channel}: ${parsed.error.message}` }
  }
  const handler = handlers[channel] as ((req: unknown) => unknown) | undefined
  if (!handler) return { ok: false, error: `No handler for ${channel}` }
  try {
    const data = (await handler(parsed.data)) as IpcResponse<typeof channel>
    return { ok: true, data } as IpcResult<IpcChannel>
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return { ok: false, error: message }
  }
}
