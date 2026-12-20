import { useTranslation } from 'react-i18next'
import { fetchPreCheck } from '../api/documentApi'
import type { PreCheckFinding, RequestType } from '../api/types'
import { useAccessToken } from '../auth/useAccessToken'
import { useAsync } from '../hooks/useAsync'
import { useLocalized } from '../i18n/useLocalized'
import { LinesSkeleton } from './Skeleton'

const statusClass = {
  PENDING: 'bg-slate-100 text-slate-800',
  OK: 'bg-green-100 text-green-900',
  NEEDS_ATTENTION: 'bg-amber-100 text-amber-900',
} as const

/**
 * Results of the automatic document pre-check (ADR 0013). Advisory only: it points the clerk at what
 * to look at, the clerk decides.
 */
export function PreCheckPanel({ caseId, type }: { caseId: string; type: RequestType }) {
  const { t } = useTranslation()
  const { text, date } = useLocalized()
  const token = useAccessToken()
  const { state, reload } = useAsync((signal) => fetchPreCheck(token, caseId, signal), [token, caseId])

  const documentLabel = (code: string) => text(type.requiredDocuments.find((r) => r.code === code)?.label) || code
  const fieldLabel = (name: string | null) =>
    (name && text(type.formSchema.fields.find((f) => f.name === name)?.label)) || name || ''
  const findingText = (f: PreCheckFinding) => t(`preCheck.findings.${f.code}`, { field: fieldLabel(f.field) })

  return (
    <div className="card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{t('preCheck.title')}</h2>
        <button type="button" className="text-brand-900 underline" onClick={reload}>
          {t('preCheck.refresh')}
        </button>
      </div>
      <p className="text-sm text-slate-600">{t('preCheck.advisory')}</p>

      {state.status === 'loading' && <LinesSkeleton />}
      {state.status === 'error' && <p role="alert">{t('errors.DOCUMENT_SERVICE_UNAVAILABLE')}</p>}
      {state.status === 'success' && (
        <>
          <p>
            <span className={`rounded px-2 py-1 text-sm font-medium ${statusClass[state.data.status]}`}>
              {t(`preCheck.status.${state.data.status}`, { count: state.data.warningCount })}
            </span>
          </p>
          <ul className="space-y-4">
            {state.data.documents.map((doc) => (
              <li key={doc.documentId} className="border-t border-slate-200 pt-3">
                <p className="font-medium">
                  {documentLabel(doc.declaredType)}: {doc.fileName}
                </p>
                {doc.status === 'PENDING' && <p className="text-sm">{t('preCheck.documentPending')}</p>}
                {doc.detectedType && (
                  <p className="text-sm text-slate-700">
                    {t('preCheck.detected', {
                      type: documentLabel(doc.detectedType),
                      confidence: Math.round((doc.typeConfidence ?? 0) * 100),
                    })}
                  </p>
                )}
                {doc.detectedType && doc.expiresOn && (
                  <p className="text-sm text-slate-700">{t('preCheck.expiresOn', { date: date(doc.expiresOn) })}</p>
                )}
                {doc.summary && <p className="text-sm text-slate-700 italic">{doc.summary}</p>}
                {doc.findings.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {doc.findings.map((f) => (
                      <li
                        key={`${f.code}-${f.field ?? ''}`}
                        className={f.severity === 'WARNING' ? 'text-amber-900' : 'text-green-900'}
                      >
                        <span aria-hidden="true">{f.severity === 'WARNING' ? '⚠ ' : '✓ '}</span>
                        <span className="sr-only">{t(`preCheck.severity.${f.severity}`)}: </span>
                        {findingText(f)}
                      </li>
                    ))}
                  </ul>
                )}
                {doc.classifier && (
                  <p className="mt-1 text-xs text-slate-500">{t('preCheck.classifier', { name: doc.classifier })}</p>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
