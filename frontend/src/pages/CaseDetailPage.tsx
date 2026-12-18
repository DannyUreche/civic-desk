import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router'
import { fetchMyCase, fetchRequestType, respondToInfoRequest } from '../api/caseApi'
import { downloadDocument, fetchCaseDocuments } from '../api/documentApi'
import { ApiError } from '../api/http'
import type { CaseDetail, RequestType, StoredDocument } from '../api/types'
import { useAccessToken } from '../auth/useAccessToken'
import { CertificatePanel } from '../components/CertificatePanel'
import { DocumentUploader } from '../components/DocumentUploader'
import { FormDataList } from '../components/FormDataList'
import { StatusBadge } from '../components/StatusBadge'
import { Timeline } from '../components/Timeline'
import { useAsync } from '../hooks/useAsync'
import { useLocalized } from '../i18n/useLocalized'
import { PageSkeleton } from '../components/Skeleton'
import { useLiveReload } from '../hooks/useLiveReload'

/** A citizen's view of one of their cases: data, documents and timeline. */
export function CaseDetailPage() {
  const { id = '' } = useParams()
  const { t } = useTranslation()
  const { text, date, money } = useLocalized()
  const token = useAccessToken()

  const { state, reload } = useAsync(async (signal) => {
    const detail = await fetchMyCase(token, id, signal)
    const [type, documents] = await Promise.all([
      fetchRequestType(detail.requestTypeCode, signal),
      fetchCaseDocuments(token, id, signal).catch(() => null), // the page still works without documents
    ])
    return { detail, type, documents }
  }, [token, id])
  // Another person acted on this case (clerk, head, pre-check): show it without a refresh (ADR 0026).
  useLiveReload(id, reload)

  if (state.status === 'loading') return <PageSkeleton />
  if (state.status === 'error') return <p role="alert">{t('errors.LOAD_FAILED')}</p>
  const { detail, type, documents } = state.data

  return (
    <section className="space-y-6">
      <Link to="/citizen" className="text-brand-900 underline">
        ← {t('citizen.title')}
      </Link>
      <div className="flex flex-wrap items-center gap-4">
        <h1 className="page-title">{text(detail.requestTypeName)}</h1>
        <StatusBadge status={detail.status} />
      </div>
      {detail.registrationNumber && (
        <p>
          <Link
            to={`/appointments?case=${detail.id}&department=${detail.department}`}
            className="text-brand-900 underline"
          >
            {t('appointments.forThisRequest')}
          </Link>
        </p>
      )}

      {detail.status === 'NEEDS_INFO' && (
        <InfoRequestPanel token={token} detail={detail} type={type} documents={documents ?? []} onDone={reload} />
      )}
      {detail.status === 'APPROVED' && <CertificatePanel caseId={detail.id} />}
      {detail.status === 'REJECTED' && detail.decisionReason && (
        <div className="rounded border-2 border-red-400 bg-red-50 p-4">
          <h2 className="font-semibold text-red-900">{t('case.rejectionReason')}</h2>
          <p className="mt-1 whitespace-pre-line">{detail.decisionReason}</p>
        </div>
      )}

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
            <FormDataList type={type} formData={detail.formData} />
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
                    <button type="button" className="text-brand-900 underline" onClick={() => void downloadDocument(token, doc)}>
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

/** NEEDS_INFO: the clerk's question, extra uploads and the citizen's answer. */
function InfoRequestPanel(props: {
  token: string
  detail: CaseDetail
  type: RequestType
  documents: StoredDocument[]
  onDone: () => void
}) {
  const { t } = useTranslation()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const question = [...props.detail.timeline].reverse().find((e) => e.type === 'INFO_REQUESTED')

  const send = async () => {
    setBusy(true)
    setError(null)
    try {
      await respondToInfoRequest(props.token, props.detail.id, message)
      props.onDone()
    } catch (e) {
      const code = e instanceof ApiError ? (e.errors[0]?.code ?? e.code) : undefined
      setError(t(`errors.${code ?? 'GENERIC'}`, { defaultValue: t('errors.GENERIC') }))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card space-y-4 border-2 border-amber-500">
      <h2 className="text-xl font-semibold">{t('infoRequest.title')}</h2>
      {question?.message && (
        <blockquote className="border-l-4 border-amber-500 bg-amber-50 p-3 whitespace-pre-line">
          {question.message}
          <footer className="mt-1 text-sm text-slate-600">— {question.actorName}</footer>
        </blockquote>
      )}
      <p className="text-sm text-slate-600">{t('infoRequest.documentsHint')}</p>
      {props.type.requiredDocuments.map((requirement) => (
        <DocumentUploader
          key={requirement.code}
          token={props.token}
          caseId={props.detail.id}
          requirement={requirement}
          documents={props.documents.filter((d) => d.documentType === requirement.code)}
          onChanged={props.onDone}
          missing={false}
        />
      ))}
      <div>
        <label htmlFor="info-answer" className="mb-1 block font-medium">
          {t('infoRequest.answer')}
        </label>
        <textarea
          id="info-answer"
          className="input h-28"
          maxLength={2000}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'info-answer-error' : undefined}
        />
        {error && (
          <p id="info-answer-error" role="alert" className="mt-1 text-sm font-medium text-red-800">
            {error}
          </p>
        )}
      </div>
      <button type="button" className="btn-primary" disabled={busy} onClick={() => void send()}>
        {busy ? t('common.saving') : t('infoRequest.send')}
      </button>
    </div>
  )
}
