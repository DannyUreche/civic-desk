import { useTranslation } from 'react-i18next'
import { useOnline } from '../hooks/useOnline'

/** Says when the device is offline: saved public pages still open, actions wait for the connection. */
export function OfflineBanner() {
  const { t } = useTranslation()
  if (useOnline()) return null
  return (
    <p role="status" className="bg-amber-100 px-4 py-2 text-center font-medium text-amber-900">
      {t('offline.banner')}
    </p>
  )
}
