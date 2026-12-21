import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { fetchUnreadCount, NOTIFICATIONS_CHANGED } from '../api/notificationApi'
import { useAccessToken } from '../auth/useAccessToken'

/** A fallback only: the live stream (LiveUpdates) refreshes the count as soon as a notification arrives. */
const POLL_MS = 300_000

/** Link to the inbox with the unread count, refreshed by the live stream, after read changes and every 5 minutes. */
export function NotificationBell() {
  const { t } = useTranslation()
  const token = useAccessToken()
  const [count, setCount] = useState(0)

  useEffect(() => {
    if (!token) return
    const controller = new AbortController()
    let latest = 0
    const load = () => {
      // Answers can arrive out of order (a slow poll after a quick refresh): only the newest request sets the count.
      const request = ++latest
      fetchUnreadCount(token, controller.signal)
        .then((value) => {
          if (request === latest) setCount(value)
        })
        .catch(() => {
          // The bell is a hint: if notification-service is down the rest of the app keeps working.
        })
    }
    load()
    const timer = window.setInterval(load, POLL_MS)
    window.addEventListener(NOTIFICATIONS_CHANGED, load)
    return () => {
      controller.abort()
      window.clearInterval(timer)
      window.removeEventListener(NOTIFICATIONS_CHANGED, load)
    }
  }, [token])

  // The badge text is part of the name (WCAG 2.5.3 Label in Name), also when it is shortened to 99+.
  const badge = count > 99 ? '99+' : String(count)
  const label = count > 0 ? t('notifications.bellUnread', { count, badge }) : t('notifications.title')
  return (
    <Link to="/notifications" className="relative flex size-11 items-center justify-center rounded-control text-white hover:bg-white/10 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-400" aria-label={label} title={label}>
      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
        <path d="M13.73 21a2 2 0 0 1-3.46 0" />
      </svg>
      {count > 0 && (
        <span
          aria-hidden="true"
          className="absolute -top-0.5 -right-0.5 min-w-5 rounded-full bg-red-700 px-1 text-center text-xs font-bold text-white"
        >
          {badge}
        </span>
      )}
    </Link>
  )
}
