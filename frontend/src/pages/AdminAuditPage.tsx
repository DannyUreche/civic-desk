import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { fetchAudit, verifyAudit } from '../api/backOfficeApi'
import type { AuditVerification } from '../api/types'
import { useAccessToken } from '../auth/useAccessToken'
import { useAsync } from '../hooks/useAsync'
import { useLocalized } from '../i18n/useLocalized'
import { TableSkeleton } from '../components/Skeleton'

/** Read-only view of the hash-chained audit log, with an integrity check (ADR 0009). */
export function AdminAuditPage() {
  const { t } = useTranslation()
  const { dateTime } = useLocalized()
  const token = useAccessToken()
  const [filter, setFilter] = useState('')
  const [entityId, setEntityId] = useState('')
  const [verification, setVerification] = useState<AuditVerification | null>(null)
  const [verifyError, setVerifyError] = useState(false)
  const { state } = useAsync((signal) => fetchAudit(token, { entityId: entityId || undefined }, signal), [token, entityId])

  const verify = async () => {
    setVerifyError(false)
    try {
      setVerification(await verifyAudit(token))
    } catch {
      setVerifyError(true)
    }
  }

  return (
    <section className="space-y-6">
      <Link to="/admin" className="text-brand-900 underline">
        ← {t('admin.title')}
      </Link>
      <h1 className="page-title">{t('audit.title')}</h1>
      <p className="max-w-3xl">{t('audit.intro')}</p>

      <div className="card space-y-3">
        <button type="button" className="btn-primary" onClick={() => void verify()}>
          {t('audit.verify')}
        </button>
        <div role="status">
          {verification &&
            (verification.valid ? (
              <p className="font-medium text-green-900">{t('audit.valid', { count: verification.checkedEntries })}</p>
            ) : (
              <p className="font-medium text-red-800">
                {verification.firstBrokenId !== null
                  ? t('audit.broken', { id: verification.firstBrokenId })
                  : t('audit.brokenAnchor', { day: verification.firstBrokenAnchor })}
              </p>
            ))}
          {verifyError && <p className="text-red-800">{t('errors.GENERIC')}</p>}
        </div>
      </div>

      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          setEntityId(filter.trim())
        }}
      >
        <div>
          <label htmlFor="audit-entity" className="mb-1 block font-medium">
            {t('audit.entityFilter')}
          </label>
          <input id="audit-entity" className="input w-96 max-w-full font-mono" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </div>
        <button type="submit" className="btn-secondary">
          {t('audit.filter')}
        </button>
      </form>

      {state.status === 'loading' && <TableSkeleton />}
      {state.status === 'error' && <p role="alert">{t('errors.LOAD_FAILED')}</p>}
      {state.status === 'success' && (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse bg-white text-left text-sm">
            <caption className="sr-only">{t('audit.title')}</caption>
            <thead>
              <tr className="border-b-2 border-slate-300">
                <th scope="col" className="p-2">#</th>
                <th scope="col" className="p-2">{t('audit.when')}</th>
                <th scope="col" className="p-2">{t('audit.who')}</th>
                <th scope="col" className="p-2">{t('audit.action')}</th>
                <th scope="col" className="p-2">{t('audit.entity')}</th>
                <th scope="col" className="p-2">{t('audit.hash')}</th>
              </tr>
            </thead>
            <tbody>
              {state.data.items.map((entry) => (
                <tr key={entry.id} className="border-b border-slate-200 align-top">
                  <td className="p-2">{entry.id}</td>
                  <td className="p-2 whitespace-nowrap">{dateTime(entry.occurredAt)}</td>
                  <td className="p-2">
                    {entry.actorName}
                    <span className="block text-xs text-slate-600">{entry.actorRoles}</span>
                  </td>
                  <td className="p-2 font-mono">{entry.action}</td>
                  <td className="p-2">
                    <span className="block font-mono text-xs">{entry.entityId}</span>
                    <span className="block text-xs text-slate-600 break-all">{entry.details}</span>
                  </td>
                  <td className="p-2 font-mono text-xs" title={entry.hash}>
                    {entry.hash.slice(0, 12)}…
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
