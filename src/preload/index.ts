import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { isEventChannel, isInvokeChannel, type MusiccApi } from '../shared/ipc-contract'

// Hanya channel yang terdaftar di kontrak yang diteruskan (allowlist).
const api: MusiccApi = {
  invoke(channel, ...args) {
    if (!isInvokeChannel(channel)) {
      return Promise.resolve({
        ok: false,
        error: { code: 'INVALID_INPUT', message: `Channel IPC tidak dikenal: ${String(channel)}` }
      })
    }
    return ipcRenderer.invoke(channel, args[0])
  },

  on(channel, listener) {
    if (!isEventChannel(channel)) throw new Error(`Event IPC tidak dikenal: ${String(channel)}`)
    const wrapped = (_event: IpcRendererEvent, payload: unknown): void =>
      listener(payload as Parameters<typeof listener>[0])
    ipcRenderer.on(channel, wrapped)
    return () => {
      ipcRenderer.removeListener(channel, wrapped)
    }
  }
}

contextBridge.exposeInMainWorld('api', api)
