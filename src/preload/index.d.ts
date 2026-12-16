import type { MusiccApi } from '../shared/ipc-contract'

declare global {
  interface Window {
    api: MusiccApi
  }
}
