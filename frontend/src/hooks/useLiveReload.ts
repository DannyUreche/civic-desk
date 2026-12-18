import { useEffect, useRef } from 'react'
import { LIVE_EVENT, type LiveEvent } from '../api/liveApi'

/** Calls reload when a pushed notification concerns this case (or any case when caseId is null). */
export function useLiveReload(caseId: string | null, reload: () => void) {
  const reloadRef = useRef(reload)
  useEffect(() => {
    reloadRef.current = reload
  }, [reload])

  useEffect(() => {
    const listener = (event: Event) => {
      const live = (event as CustomEvent<LiveEvent>).detail
      if (caseId === null || live.caseId === caseId) reloadRef.current()
    }
    window.addEventListener(LIVE_EVENT, listener)
    return () => window.removeEventListener(LIVE_EVENT, listener)
  }, [caseId])
}
