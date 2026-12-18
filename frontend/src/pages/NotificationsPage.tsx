import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { type AppNotification, fetchNotifications, markAllRead, markRead } from '../api/notificationApi'
import { useAccessToken } from '../auth/useAccessToken'
import { useAsync } from '../hooks/useAsync'
import { useLocalized } from '../i18n/useLocalized'
import { CardsSkeleton } from '../components/Skeleton'
import { useLiveReload } from '../hooks/useLiveReload'

/** Inbox of in-app notifications (own ones, plus department ones for heads of department). */
export function NotificationsPage() {
  const { t } = useTranslation()
  const { language, dateTime } = useLocalized()
  const token = useAccessToken()
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [actionError, setActionError] = useState(false)
  const { state, reload } = useAsync((signal) => fetchNotifications(token, unreadOnly, signal), [token, unreadOnly])
  useLiveReload(null, reload)

  const run = async (action: () => Promise<void>) => {
    setActionError(false)
    try {
      await action()
      reload()
    } catch {
      setActionError(true)
    }
  }

  const title = (n: AppNotification) => (language === 'en' ? n.titleEn : n.titleRo)
  const body = (n: AppNotification) => (language === 'en' ? n.bodyEn : n.bodyRo)

  return (
    <section className="space-y-6">
      <h1 className="page-title">{t('notifications.title')}</h1>
      <p className="max-w-3xl">{t('notifications.intro')}</p>

      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} />
          {t('notifications.unreadOnly')}
        </label>
        <button type="button" className="btn-secondary" onClick={() => void run(() => markAllRead(token))}>
          {t('notifications.markAllRead')}
        </button>
      </div>
      {actionError && <p role="alert">{t('errors.GENERIC')}</p>}

      {state.status === 'loading' && <CardsSkeleton grid={false} />}
      {state.status === 'error' && <p role="alert">{t('errors.LOAD_FAILED')}</p>}
      {state.status === 'success' && state.data.length === 0 && <p>{t('notifications.empty')}</p>}
      {state.status === 'success' && state.data.length > 0 && (
        <ul className="space-y-3">
          {state.data.map((n) => (
            <li key={n.id} className={`card space-y-2 ${n.read ? '' : 'border-l-4 border-l-brand-900'}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-lg font-semibold">
                  {!n.read && <span className="sr-only">{t('notifications.unread')}: </span>}
                  {title(n)}
                </h2>
                <time dateTime={n.createdAt} className="text-sm text-slate-600">
                  {dateTime(n.createdAt)}
                </time>
              </div>
              <p className="whitespace-pre-line">{body(n)}</p>
              <div className="flex flex-wrap gap-3">
                <Link
                  to={n.link}
                  className="text-brand-900 underline"
                  onClick={() => {
                    if (!n.read) void markRead(token, n.id).catch(() => undefined)
                  }}
                >
                  {t('notifications.open')}
                </Link>
                {!n.read && (
                  <button type="button" className="text-brand-900 underline" onClick={() => void run(() => markRead(token, n.id))}>
                    {t('notifications.markRead')}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
