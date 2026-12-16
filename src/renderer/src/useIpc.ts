import { useEffect, useEffectEvent, useState } from 'react'
import type { Result } from '../../shared/ipc-contract'

interface Loaded<T> {
  id: string
  version: number
  data: T | null
  error: string | null
}

/**
 * Memuat data lewat IPC. `id` = identitas data (mis. "album:5"); `version` = versi pustaka.
 * Saat hanya versi yang berubah, data lama tetap ditampilkan selama memuat ulang (tanpa kedip).
 */
export function useIpc<T>(
  load: () => Promise<Result<T>>,
  id: string,
  version: number
): { data: T | null; error: string | null; loading: boolean } {
  const [state, setState] = useState<Loaded<T>>({ id: '', version: -1, data: null, error: null })
  const run = useEffectEvent(load)

  useEffect(() => {
    let active = true
    void run().then((r) => {
      if (!active) return
      setState(
        r.ok
          ? { id, version, data: r.data, error: null }
          : { id, version, data: null, error: r.error.message }
      )
    })
    return () => {
      active = false
    }
  }, [id, version])

  const sameId = state.id === id
  return {
    data: sameId ? state.data : null,
    error: sameId && state.version === version ? state.error : null,
    loading: !sameId || state.version !== version
  }
}
