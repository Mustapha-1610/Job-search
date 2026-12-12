import { contextBridge, ipcRenderer } from 'electron'
import type { RendererApi } from '@shared/ipc'

// Must match INVOKE_CHANNEL in src/main/ipc/register.ts. Duplicated on purpose:
// the sandboxed preload should not import main-process modules.
const INVOKE_CHANNEL = 'jf:invoke'

const api: RendererApi = {
  invoke: (channel, ...args) => ipcRenderer.invoke(INVOKE_CHANNEL, channel, args[0])
}

contextBridge.exposeInMainWorld('api', api)
