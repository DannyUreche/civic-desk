import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router'
import { fetchMyCase, fetchRequestType } from '../api/caseApi'
import { downloadDocument, fetchCaseDocuments } from '../api/documentApi'
import type { FormValue } from '../api/types'
import { useAccessToken } from '../auth/useAccessToken'
import { StatusBadge } from '../components/StatusBadge'
import { Timeline } from '../components/Timeline'
import { isGeoPoint } from '../forms/validateForm'
import { useAsync } from '../hooks/useAsync'
import { useLocalized } from '../i18n/useLocalized'

/** A citizen's view of one of their cases: data, documents and timeline. */
export function CaseDetailPage() {
  const { id = '' } = useParams()
  const { t } = useTranslation()
  const { text, date, money } = useLocalized()
  const token = useAccessToken()

  const { state } = useAsync(async (signal) => {
    const detail = await fetchMyCase(token, id, signal)
    const [type, documents] = await Promise.all([
      fetchRequestType(detail.requestTypeCode, signal),
      fetchCaseDocuments(token, id, signal).catch(() => null), // the page still works without documents
    ])
    return { detail, type, documents }
  }, [token, id])

  if (state.status === 'loading') return <p role="status">{t('common.loading')}</p>
  if (state.status === 'error') return <p role="alert">{t('errors.LOAD_FAILED')}</p>
  const { detail, type, documents } = state.data

  const show = (value: FormValue | undefined, name: string) => {
    if (value === undefined || value === null || value === '') return '—'
    if (typeof value === 'boolean') return value ? t('common.yes') : t('common.no')
    if (isGeoPoint(value)) return `${value.lat}, ${value.lng}`
    const option = type.formSchema.fields.find((f) => f.name === name)?.options?.find((o) => o.value === value)
    return option ? text(option.label) : String(value)
  }

  return (
    <section className="space-y-6">
      <Link to="/citizen" className="text-blue-900 underline">
        ← {t('citizen.title')}
      </Link>
      <div className="flex flex-wrap items-center gap-4">
        <h1 className="text-3xl font-bold">{text(detail.requestTypeName)}</h1>
        <StatusBadge status={detail.status} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <div className="card">
            <h2 className="mb-3 text-lg font-semibold">{t('case.summary')}</h2>
            <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
              <dt className="font-medium">{t('case.registrationNumber')}</dt>
              <dd className="font-mono">{detail.registrationNumber ?? '—'}</dd>
              <dt className="font-medium">{t('case.submittedAt')}</dt>
              <dd>{date(detail.submittedAt)}</dd>
              <dt className="font-medium">{t('case.dueDate')}</dt>
              <dd>{date(detail.slaDueAt)}</dd>
              {detail.feeAmount > 0 && (
                <>
                  <dt className="font-medium">{t('payment.amount')}</dt>
                  <dd>
                    {money(detail.feeAmount)} – {detail.paymentReference ?? t('payment.notPaid')}
                  </dd>
                </>
              )}
            </dl>
          </div>

          <div className="card">
            <h2 className="mb-3 text-lg font-semibold">{t('case.details')}</h2>
            <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
              {type.formSchema.fields.map((field) => (
                <div key={field.name} className="contents">
                  <dt className="font-medium">{text(field.label)}</dt>
                  <dd className="whitespace-pre-line">{show(detail.formData[field.name], field.name)}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="card">
            <h2 className="mb-3 text-lg font-semibold">{t('wizard.steps.documents')}</h2>
            {documents === null ? (
              <p role="alert">{t('errors.DOCUMENT_SERVICE_UNAVAILABLE')}</p>
            ) : documents.length === 0 ? (
              <p>—</p>
            ) : (
              <ul className="space-y-2">
                {documents.map((doc) => (
                  <li key={doc.id}>
                    <span className="font-medium">
                      {text(type.requiredDocuments.find((r) => r.code === doc.documentType)?.label)}:
                    </span>{' '}
                    <button type="button" className="text-blue-900 underline" onClick={() => void downloadDocument(token, doc)}>
                      {doc.fileName}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="card h-fit">
          <h2 className="mb-4 text-lg font-semibold">{t('case.timeline')}</h2>
          <Timeline entries={detail.timeline} />
        </div>
      </div>
    </section>
  )
}
