import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router'
import { approveCase, claimCase, decideCase, fetchBackOfficeCase, releaseCase, requestInfo } from '../api/backOfficeApi'
import { fetchRequestType } from '../api/caseApi'
import { downloadDocument, fetchStaffDocuments } from '../api/documentApi'
import { ApiError } from '../api/http'
import type { BackOfficeCase, Decision } from '../api/types'
import { useAccessToken } from '../auth/useAccessToken'
import { CopilotPanel } from '../components/CopilotPanel'
import { FormDataList } from '../components/FormDataList'
import { PreCheckPanel } from '../components/PreCheckPanel'
import { SimilarIssuesPanel } from '../components/SimilarIssuesPanel'
import { SlaBadge } from '../components/SlaBadge'
import { StatusBadge } from '../components/StatusBadge'
import { Timeline } from '../components/Timeline'
import { useAsync } from '../hooks/useAsync'
import { useLocalized } from '../i18n/useLocalized'
import { PageSkeleton } from '../components/Skeleton'
import { useLiveReload } from '../hooks/useLiveReload'

/** One case in the back office: data, documents, full timeline and the actions the API allows. */
export function BackOfficeCasePage() {
  const { id = '' } = useParams()
  const { t } = useTranslation()
  const { text, date, money } = useLocalized()
  const token = useAccessToken()
  const [draft, setDraft] = useState<{ text: string } | null>(null)

  const { state, reload } = useAsync(async (signal) => {
    const detail = await fetchBackOfficeCase(token, id, signal)
    const [type, documents] = await Promise.all([
      fetchRequestType(detail.requestTypeCode, signal),
      fetchStaffDocuments(token, id, signal).catch(() => null), // the page still works without documents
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
      <Link to="/back-office" className="text-brand-900 underline">
        ← {t('backOffice.title')}
      </Link>
      <div className="flex flex-wrap items-center gap-4">
        <h1 className="page-title">
          {text(detail.requestTypeName)} <span className="font-mono text-xl">{detail.registrationNumber}</span>
        </h1>
        <StatusBadge status={detail.status} />
        <SlaBadge state={detail.slaState} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <ActionPanel token={token} detail={detail} onDone={reload} draft={draft} />

          {(['SUBMITTED', 'PRE_CHECK', 'IN_REVIEW'] as const).some((s) => s === detail.status) && (
            <CopilotPanel
              caseId={detail.id}
              type={type}
              onUseDraft={detail.allowedActions.includes('REQUEST_INFO') ? (text) => setDraft({ text }) : undefined}
            />
          )}

          <div className="card">
            <h2 className="mb-3 text-lg font-semibold">{t('case.summary')}</h2>
            <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
              <dt className="font-medium">{t('backOffice.applicant')}</dt>
              <dd>
                {detail.applicantName}
                {detail.applicantEmail && <span className="text-slate-600"> ({detail.applicantEmail})</span>}
              </dd>
              <dt className="font-medium">{t('case.submittedAt')}</dt>
              <dd>{date(detail.submittedAt)}</dd>
              <dt className="font-medium">{t('case.dueDate')}</dt>
              <dd>{date(detail.slaDueAt)}</dd>
              <dt className="font-medium">{t('backOffice.assignee')}</dt>
              <dd>{detail.assigneeName ?? '—'}</dd>
              {detail.feeAmount > 0 && (
                <>
                  <dt className="font-medium">{t('payment.amount')}</dt>
                  <dd>
                    {money(detail.feeAmount)} – {detail.paymentReference ?? t('payment.notPaid')}
                  </dd>
                </>
              )}
              {detail.requiresApproval && (
                <>
                  <dt className="font-medium">{t('backOffice.approvalStep')}</dt>
                  <dd>{t('backOffice.approvalRequired')}</dd>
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
                      {text(type.requiredDocuments.find((r) => r.code === doc.documentType)?.label) ||
                        doc.documentType}
                      :
                    </span>{' '}
                    <button
                      type="button"
                      className="text-brand-900 underline"
                      onClick={() => void downloadDocument(token, doc, true)}
                    >
                      {doc.fileName}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {documents !== null && documents.length > 0 && <PreCheckPanel caseId={detail.id} type={type} />}

          {detail.requestTypeCode === 'PUBLIC_ISSUE_REPORT' && <SimilarIssuesPanel caseId={detail.id} />}
        </div>

        <div className="card h-fit">
          <h2 className="mb-4 text-lg font-semibold">{t('case.timeline')}</h2>
          <Timeline entries={detail.timeline} />
        </div>
      </div>
    </section>
  )
}

/** Shows only the actions the API lists for this user; the API enforces them again. */
function ActionPanel({
  token,
  detail,
  onDone,
  draft,
}: {
  token: string
  detail: BackOfficeCase
  onDone: () => void
  /** A message proposed by the copilot; a new object each time the clerk asks for it. */
  draft: { text: string } | null
}) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [decision, setDecision] = useState<Decision>('APPROVE')
  const messageRef = useRef<HTMLTextAreaElement>(null)
  // A new draft from the copilot replaces the message (adjusted during render, not in an effect).
  const [shownDraft, setShownDraft] = useState(draft)
  if (draft !== shownDraft) {
    setShownDraft(draft)
    if (draft) setMessage(draft.text)
  }
  useEffect(() => {
    if (draft) messageRef.current?.focus()
  }, [draft])
  const can = (action: BackOfficeCase['allowedActions'][number]) => detail.allowedActions.includes(action)

  if (detail.allowedActions.length === 0) {
    return (
      <div className="card">
        <h2 className="mb-2 text-lg font-semibold">{t('backOffice.actions')}</h2>
        <p>{t(`backOffice.noActions.${detail.status}`, { defaultValue: t('backOffice.noActions.default') })}</p>
        {detail.status === 'PENDING_APPROVAL' && <Proposal detail={detail} />}
      </div>
    )
  }

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    setFieldError(null)
    try {
      await action()
      setMessage('')
      onDone()
    } catch (e) {
      if (e instanceof ApiError && e.errors.length > 0) {
        setFieldError(t(`errors.${e.errors[0]?.code ?? 'GENERIC'}`, { defaultValue: t('errors.GENERIC') }))
      } else {
        const code = e instanceof ApiError ? e.code : undefined
        setError(t(`errors.${code ?? 'GENERIC'}`, { defaultValue: t('errors.GENERIC') }))
      }
    } finally {
      setBusy(false)
    }
  }

  const messageField = (label: string) => (
    <div>
      <label htmlFor="action-message" className="mb-1 block font-medium">
        {label}
      </label>
      <textarea
        id="action-message"
        ref={messageRef}
        className="input h-28"
        maxLength={2000}
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        aria-invalid={fieldError ? true : undefined}
        aria-describedby={fieldError ? 'action-message-error' : undefined}
      />
      {fieldError && (
        <p id="action-message-error" className="mt-1 text-sm font-medium text-red-800">
          {fieldError}
        </p>
      )}
    </div>
  )

  return (
    <div className="card space-y-4" aria-busy={busy}>
      <h2 className="text-lg font-semibold">{t('backOffice.actions')}</h2>
      {error && (
        <p role="alert" className="rounded border-2 border-red-700 bg-red-50 p-3 text-red-800">
          {error}
        </p>
      )}

      {can('CLAIM') && (
        <button type="button" className="btn-primary" disabled={busy} onClick={() => void run(() => claimCase(token, detail.id))}>
          {t('backOffice.claim')}
        </button>
      )}

      {can('DECIDE') && (
        <fieldset className="space-y-3">
          <legend className="font-medium">{t('backOffice.decision')}</legend>
          <div className="flex flex-wrap gap-4">
            {(['APPROVE', 'REJECT'] as const).map((d) => (
              <label key={d} className="flex items-center gap-2">
                <input type="radio" name="decision" checked={decision === d} onChange={() => setDecision(d)} />
                {t(`backOffice.decide.${d}`)}
              </label>
            ))}
          </div>
          {messageField(decision === 'REJECT' ? t('backOffice.rejectReason') : t('backOffice.note'))}
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              className="btn-primary"
              disabled={busy}
              onClick={() => void run(() => decideCase(token, detail.id, decision, message))}
            >
              {detail.requiresApproval ? t('backOffice.sendForApproval') : t('backOffice.saveDecision')}
            </button>
            {can('REQUEST_INFO') && (
              <button
                type="button"
                className="btn-secondary"
                disabled={busy}
                onClick={() => void run(() => requestInfo(token, detail.id, message))}
              >
                {t('backOffice.requestInfo')}
              </button>
            )}
            {can('RELEASE') && (
              <button
                type="button"
                className="btn-secondary"
                disabled={busy}
                onClick={() => void run(() => releaseCase(token, detail.id))}
              >
                {t('backOffice.release')}
              </button>
            )}
          </div>
          <p className="text-sm text-slate-600">{t('backOffice.requestInfoHint')}</p>
        </fieldset>
      )}

      {can('CONFIRM') && (
        <div className="space-y-3">
          <Proposal detail={detail} />
          {messageField(t('backOffice.returnComment'))}
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              className="btn-primary"
              disabled={busy}
              onClick={() => void run(() => approveCase(token, detail.id, 'CONFIRM', message))}
            >
              {t('backOffice.confirm')}
            </button>
            {can('RETURN') && (
              <button
                type="button"
                className="btn-secondary"
                disabled={busy}
                onClick={() => void run(() => approveCase(token, detail.id, 'RETURN', message))}
              >
                {t('backOffice.return')}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function Proposal({ detail }: { detail: BackOfficeCase }) {
  const { t } = useTranslation()
  if (!detail.proposedDecision) return null
  return (
    <div className="rounded border border-indigo-300 bg-indigo-50 p-3">
      <p className="font-medium">
        {t('backOffice.proposal', {
          name: detail.proposedByName ?? '—',
          decision: t(`backOffice.decide.${detail.proposedDecision}`),
        })}
      </p>
      {detail.decisionReason && <p className="mt-1 whitespace-pre-line">{detail.decisionReason}</p>}
    </div>
  )
}
