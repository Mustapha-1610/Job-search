import { ipcMain } from 'electron'
import { dispatch, type IpcHandlers } from './router'

/** The single invoke channel name; the real channel travels in the payload. */
export const INVOKE_CHANNEL = 'jf:invoke'

export function registerIpc(handlers: IpcHandlers): void {
  ipcMain.handle(INVOKE_CHANNEL, (_event, channel: unknown, payload: unknown) =>
    dispatch(handlers, channel, payload)
  )
}
