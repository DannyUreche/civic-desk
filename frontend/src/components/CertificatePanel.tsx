import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { downloadCertificate, fetchCertificate } from '../api/documentApi'
import { ApiError } from '../api/http'
import { useAccessToken } from '../auth/useAccessToken'
import { useAsync } from '../hooks/useAsync'
import { useLocalized } from '../i18n/useLocalized'
import { LinesSkeleton } from './Skeleton'

/** Download of the certificate issued for an approved case; it appears a few seconds after approval. */
export function CertificatePanel({ caseId }: { caseId: string }) {
  const { t } = useTranslation()
  const { date } = useLocalized()
  const token = useAccessToken()
  const [downloadFailed, setDownloadFailed] = useState(false)
  const { state, reload } = useAsync((signal) => fetchCertificate(token, caseId, signal), [token, caseId])

  const notYet = state.status === 'error' && state.error instanceof ApiError && state.error.status === 404

  return (
    <div className="rounded border-2 border-green-500 bg-green-50 p-4">
      <h2 className="font-semibold text-green-900">{t('certificate.title')}</h2>
      {state.status === 'loading' && <LinesSkeleton />}
      {notYet && (
        <p className="mt-1">
          {t('certificate.pending')}{' '}
          <button type="button" className="text-brand-900 underline" onClick={reload}>
            {t('preCheck.refresh')}
          </button>
        </p>
      )}
      {state.status === 'error' && !notYet && <p role="alert">{t('errors.DOCUMENT_SERVICE_UNAVAILABLE')}</p>}
      {state.status === 'success' && (
        <div className="mt-2 space-y-2">
          <p>
            {t('certificate.issued', { number: state.data.certificateNumber, date: date(state.data.issuedAt) })}
          </p>
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              setDownloadFailed(false)
              downloadCertificate(token, state.data).catch(() => setDownloadFailed(true))
            }}
          >
            {t('certificate.download')}
          </button>
          {downloadFailed && <p role="alert">{t('errors.GENERIC')}</p>}
          <p className="text-sm">
            {t('certificate.verifyHint')}{' '}
            <Link to={`/verify/${state.data.verificationCode}`} className="text-brand-900 underline">
              {state.data.verificationCode}
            </Link>
          </p>
        </div>
      )}
    </div>
  )
}
