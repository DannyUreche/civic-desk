import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from 'react-oidc-context'
import { eraseMyAccount, exportMyData } from '../api/accountApi'
import { ApiError } from '../api/http'
import { config } from '../config'

/**
 * The citizen's rights over their data (GDPR, ADR 0023): a copy of everything CivicDesk holds about them, and
 * erasure of the account. The app data goes first; then Keycloak asks once more and deletes the login itself.
 */
export function MyData({ canErase }: { canErase: boolean }) {
  const { t } = useTranslation()
  const auth = useAuth()
  const token = auth.user?.access_token ?? ''
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [understood, setUnderstood] = useState(false)
  const [erasing, setErasing] = useState(false)

  const download = async () => {
    setExporting(true)
    setError(null)
    try {
      const data = await exportMyData(token)
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = `civicdesk-${new Date().toISOString().slice(0, 10)}.json`
      link.click()
      URL.revokeObjectURL(link.href)
    } catch {
      setError('GENERIC')
    } finally {
      setExporting(false)
    }
  }

  const erase = async () => {
    setErasing(true)
    setError(null)
    try {
      await eraseMyAccount(token)
      // Forget the session here, then let Keycloak confirm and delete the account itself.
      await auth.removeUser()
      await auth.signinRedirect({ extraQueryParams: { kc_action: 'delete_account' } })
    } catch (e) {
      setError(e instanceof ApiError && e.code ? e.code : 'GENERIC')
      setErasing(false)
    }
  }

  // The public demo's accounts are shared by every visitor: nobody may delete them (ADR 0019).
  const erasable = canErase && !config.demoPassword

  return (
    <div className="card space-y-4">
      <h2 className="section-title">{t('myData.title')}</h2>
      <p>{t('myData.exportText')}</p>
      <button type="button" className="btn-secondary" onClick={() => void download()} disabled={exporting}>
        {exporting ? t('myData.exporting') : t('myData.export')}
      </button>

      {erasable && (
        <div className="space-y-3 border-t border-slate-200 pt-4">
          <h3 className="font-semibold">{t('myData.eraseTitle')}</h3>
          <p>{t('myData.eraseText')}</p>
          {!confirming ? (
            <button type="button" className="btn-secondary" onClick={() => setConfirming(true)}>
              {t('myData.erase')}
            </button>
          ) : (
            <div className="space-y-3 rounded-lg border border-red-300 p-4">
              <ul className="list-disc space-y-1 pl-5">
                <li>{t('myData.deleted')}</li>
                <li>{t('myData.kept')}</li>
                <li>{t('myData.keycloak')}</li>
              </ul>
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
                {t('myData.understood')}
              </label>
              <div className="flex flex-wrap gap-3">
                <button type="button" className="btn-danger" disabled={!understood || erasing} onClick={() => void erase()}>
                  {t('myData.confirm')}
                </button>
                <button type="button" className="btn-secondary" onClick={() => setConfirming(false)}>
                  {t('common.cancel')}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="text-red-800">
          {t(`errors.${error}`, { defaultValue: t('errors.GENERIC') })}
        </p>
      )}
    </div>
  )
}
