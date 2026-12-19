import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { LIVE_EVENT, type LiveEvent, readLiveStream } from '../api/liveApi'
import { NOTIFICATIONS_CHANGED } from '../api/notificationApi'
import { useAccessToken } from '../auth/useAccessToken'

const FIRST_RETRY_MS = 2_000
const MAX_RETRY_MS = 30_000
/** A stream that ends sooner was refused or cut (a proxy, a token about to expire): wait as after an error. */
const MIN_STREAM_MS = 5_000
const TOAST_MS = 8_000

/**
 * One live connection per signed-in tab (ADR 0026). Each pushed notification refreshes the bell, lets open pages
 * reload what changed ({@link useLiveReload}) and shows a short, polite announcement with a link.
 */
export function LiveUpdates() {
  const { t } = useTranslation()
  const token = useAccessToken()
  const tokenRef = useRef(token)
  const [toast, setToast] = useState<LiveEvent | null>(null)

  useEffect(() => {
    tokenRef.current = token
  }, [token])

  const hasToken = token !== ''
  useEffect(() => {
    if (!hasToken) return
    const controller = new AbortController()
    let retry = FIRST_RETRY_MS
    const onEvent = (event: LiveEvent) => {
      retry = FIRST_RETRY_MS
      window.dispatchEvent(new CustomEvent<LiveEvent>(LIVE_EVENT, { detail: event }))
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED))
      setToast(event)
    }
    const run = async () => {
      while (!controller.signal.aborted) {
        try {
          // The latest token: the server ends the stream when the one it was opened with expires.
          const opened = Date.now()
          await readLiveStream(tokenRef.current, onEvent, controller.signal)
          if (Date.now() - opened < MIN_STREAM_MS) throw new Error('Live stream ended at once')
          retry = FIRST_RETRY_MS
        } catch {
          if (controller.signal.aborted) return
          await sleep(retry, controller.signal)
          retry = Math.min(retry * 2, MAX_RETRY_MS)
        }
      }
    }
    void run()
    return () => controller.abort()
  }, [hasToken])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), TOAST_MS)
    return () => window.clearTimeout(timer)
  }, [toast])

  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed right-4 bottom-4 z-50 max-w-sm">
      {toast && (
        <div className="card pop-in pointer-events-auto flex items-start gap-3 shadow-lg">
          <span aria-hidden="true" className="mt-1.5 size-2.5 shrink-0 rounded-full bg-green-600" />
          <div className="space-y-1">
            <p className="font-semibold">
              {toast.registrationNumber
                ? t('live.updatedNumber', { number: toast.registrationNumber })
                : t('live.updated')}
            </p>
            <Link to={toast.link} className="text-sm underline" onClick={() => setToast(null)}>
              {t('live.open')}
            </Link>
          </div>
        </div>
      )}
    </div>
  )
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(resolve, ms)
    signal.addEventListener('abort', () => {
      window.clearTimeout(timer)
      resolve()
    })
  })
}
