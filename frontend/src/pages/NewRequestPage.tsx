import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { createCase, fetchMyCase, fetchRequestType, payCase, submitCase, updateCaseFormData } from '../api/caseApi'
import { fetchCaseDocuments } from '../api/documentApi'
import { ApiError, type FieldError } from '../api/http'
import type { CaseDetail, FormData, FormValue, RequestType, StoredDocument, SubmitResult } from '../api/types'
import { useAccessToken } from '../auth/useAccessToken'
import { DocumentUploader } from '../components/DocumentUploader'
import { IdCardAutofill } from '../components/IdCardAutofill'
import { NearbyIssues } from '../components/NearbyIssues'
import { canAutofill } from '../forms/idCardFields'
import { DynamicForm } from '../forms/DynamicForm'
import { fieldId } from '../forms/fieldId'
import { ErrorSummary } from '../forms/ErrorSummary'
import { cleanFormData, isGeoPoint, messageParams, validateForm } from '../forms/validateForm'
import { useAsync } from '../hooks/useAsync'
import { useLocalized } from '../i18n/useLocalized'
import { PageSkeleton } from '../components/Skeleton'

type Step = 'details' | 'documents' | 'payment' | 'review'

/** Public issue reports get the nearby-duplicates panel (ADR 0024). */
const ISSUE_REPORT = 'PUBLIC_ISSUE_REPORT'

/** Multi-step request form. The draft lives on the server; its id is in the URL (?case=...). */
export function NewRequestPage() {
  const { code = '' } = useParams()
  const { state } = useAsync((signal) => fetchRequestType(code, signal), [code])
  const { t } = useTranslation()

  if (state.status === 'loading') return <PageSkeleton />
  if (state.status === 'error') return <p role="alert">{t('errors.LOAD_FAILED')}</p>
  return <Wizard type={state.data} />
}

function Wizard({ type }: { type: RequestType }) {
  const { t } = useTranslation()
  const { text, money, date } = useLocalized()
  const token = useAccessToken()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const caseId = params.get('case')

  const steps: Step[] = type.fee > 0 ? ['details', 'documents', 'payment', 'review'] : ['details', 'documents', 'review']
  const [stepIndex, setStepIndex] = useState(0)
  const step = steps[stepIndex] ?? 'details'
  const [caseDetail, setCaseDetail] = useState<CaseDetail | null>(null)
  const [values, setValues] = useState<FormData>({})
  const [documents, setDocuments] = useState<StoredDocument[]>([])
  const [errors, setErrors] = useState<FieldError[]>([])
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<SubmitResult | null>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)

  // Resume an existing draft (e.g. after a refresh or from "My requests").
  useEffect(() => {
    if (!caseId || caseDetail?.id === caseId) return
    const controller = new AbortController()
    fetchMyCase(token, caseId, controller.signal)
      .then((detail) => {
        if (detail.status !== 'DRAFT') {
          void navigate(`/citizen/cases/${detail.id}`, { replace: true })
          return
        }
        setCaseDetail(detail)
        setValues(detail.formData)
      })
      .catch(() => setMessage(t('errors.LOAD_FAILED')))
    return () => controller.abort()
  }, [caseId, caseDetail?.id, token, navigate, t])

  // Bumped after an upload or a delete to re-read the case's documents.
  const [documentsVersion, setDocumentsVersion] = useState(0)
  useEffect(() => {
    if (!caseId) return
    const controller = new AbortController()
    fetchCaseDocuments(token, caseId, controller.signal)
      .then(setDocuments)
      .catch(() => {
        if (!controller.signal.aborted) setMessage(t('errors.DOCUMENT_SERVICE_UNAVAILABLE'))
      })
    return () => controller.abort()
  }, [caseId, token, t, documentsVersion])

  // Move focus to the step heading so screen-reader users know the page changed.
  useEffect(() => {
    headingRef.current?.focus()
  }, [stepIndex, result])

  const goTo = (index: number) => {
    setErrors([])
    setMessage(null)
    setStepIndex(index)
  }

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setMessage(null)
    try {
      await action()
    } catch (e) {
      if (e instanceof ApiError && e.errors.length > 0) {
        setErrors(e.errors)
        const onlyDocuments = e.errors.every((err) => err.field.startsWith('documents.'))
        setStepIndex(steps.indexOf(onlyDocuments ? 'documents' : 'details'))
      } else {
        const code = e instanceof ApiError ? e.code : undefined
        setMessage(t(`errors.${code ?? 'GENERIC'}`, { defaultValue: t('errors.GENERIC') }))
      }
    } finally {
      setBusy(false)
    }
  }

  const saveDetails = () =>
    run(async () => {
      const problems = validateForm(type.formSchema, values)
      if (problems.length > 0) {
        setErrors(problems)
        return
      }
      const data = cleanFormData(type.formSchema, values)
      const saved = caseId
        ? await updateCaseFormData(token, caseId, data)
        : await createCase(token, type.code, data)
      setCaseDetail(saved)
      if (!caseId) setParams({ case: saved.id }, { replace: true })
      goTo(stepIndex + 1)
    })

  const checkDocuments = () => {
    const uploaded = new Set(documents.map((d) => d.documentType))
    const missing = type.requiredDocuments
      .filter((d) => d.required && !uploaded.has(d.code))
      .map((d) => ({ field: `documents.${d.code}`, code: 'MISSING_DOCUMENT' }))
    if (missing.length > 0) {
      setErrors(missing)
      return
    }
    goTo(stepIndex + 1)
  }

  const pay = (simulateDecline: boolean) =>
    run(async () => {
      if (!caseId) return
      setCaseDetail(await payCase(token, caseId, simulateDecline))
      goTo(stepIndex + 1)
    })

  const submit = () =>
    run(async () => {
      if (!caseId) return
      setResult(await submitCase(token, caseId))
    })

  const labelOf = (field: string) => {
    if (field.startsWith('documents.')) {
      const doc = type.requiredDocuments.find((d) => `documents.${d.code}` === field)
      return doc ? text(doc.label) : field
    }
    const def = type.formSchema.fields.find((f) => f.name === field)
    return def ? text(def.label) : field
  }
  const targetOf = (field: string) => (field.startsWith('documents.') ? field : fieldId(field))
  const paramsOf = (field: string) => messageParams(type.formSchema.fields.find((f) => f.name === field))

  if (result) {
    return (
      <section className="space-y-6">
        <h1 ref={headingRef} tabIndex={-1} className="text-3xl font-bold">
          {t('wizard.submittedTitle')}
        </h1>
        <div className="card space-y-3 border-green-600">
          <p>{t('wizard.submittedText', { name: text(type.name) })}</p>
          <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-lg">
            <dt className="font-medium">{t('case.registrationNumber')}</dt>
            <dd className="font-mono font-bold">{result.registrationNumber}</dd>
            <dt className="font-medium">{t('case.accessCode')}</dt>
            <dd className="font-mono font-bold">{result.accessCode}</dd>
            <dt className="font-medium">{t('case.dueDate')}</dt>
            <dd>{date(result.slaDueAt)}</dd>
          </dl>
          <p className="rounded bg-amber-50 p-3 text-amber-900">{t('wizard.accessCodeWarning')}</p>
        </div>
        <Link to={`/citizen/cases/${result.id}`} className="btn-primary inline-block">
          {t('wizard.viewCase')}
        </Link>
      </section>
    )
  }

  return (
    <section className="space-y-6">
      <div>
        <p className="text-sm text-slate-600">{t('wizard.newRequest')}</p>
        <h1 className="page-title">{text(type.name)}</h1>
      </div>

      <nav aria-label={t('wizard.progress')}>
        <ol className="flex flex-wrap gap-2">
          {steps.map((s, index) => (
            <li
              key={s}
              aria-current={index === stepIndex ? 'step' : undefined}
              className={`rounded px-3 py-1 text-sm ${
                index === stepIndex
                  ? 'bg-brand-900 font-semibold text-white'
                  : index < stepIndex
                    ? 'bg-brand-100 text-brand-900'
                    : 'bg-slate-100 text-slate-700'
              }`}
            >
              {t('wizard.stepOf', { current: index + 1, total: steps.length })}: {t(`wizard.steps.${s}`)}
            </li>
          ))}
        </ol>
      </nav>

      <div className="card space-y-6">
        <h2 ref={headingRef} tabIndex={-1} className="text-xl font-semibold">
          {t(`wizard.steps.${step}`)}
        </h2>

        <ErrorSummary errors={errors} labelOf={labelOf} targetOf={targetOf} paramsOf={paramsOf} />
        {message && (
          <p role="alert" className="rounded border border-red-300 bg-red-50 p-3 text-red-800">
            {message}
          </p>
        )}

        {step === 'details' && canAutofill(type.formSchema.fields) && (
          <IdCardAutofill
            fields={type.formSchema.fields}
            values={values}
            onFill={(patch) => setValues((v) => ({ ...v, ...patch }))}
          />
        )}

        {step === 'details' && (
          <DynamicForm
            schema={type.formSchema}
            values={values}
            errors={errors}
            onChange={(name: string, value: FormValue) => setValues((v) => ({ ...v, [name]: value }))}
          />
        )}

        {step === 'details' && type.code === ISSUE_REPORT && (
          <NearbyIssues
            location={isGeoPoint(values.location) ? values.location : null}
            category={typeof values.category === 'string' && values.category ? values.category : null}
          />
        )}

        {step === 'documents' && caseId && (
          <div className="space-y-4">
            <p>{t('documents.intro')}</p>
            {type.requiredDocuments.map((requirement) => (
              <DocumentUploader
                key={requirement.code}
                token={token}
                caseId={caseId}
                requirement={requirement}
                documents={documents.filter((d) => d.documentType === requirement.code)}
                onChanged={() => setDocumentsVersion((v) => v + 1)}
                missing={errors.some((e) => e.field === `documents.${requirement.code}`)}
              />
            ))}
          </div>
        )}

        {step === 'payment' && (
          <div className="space-y-4">
            <p className="text-lg">
              {t('payment.amount')}: <strong>{money(type.fee)}</strong>
            </p>
            {caseDetail?.paymentReference ? (
              <p className="rounded bg-green-50 p-3 text-green-900">
                {t('payment.paid', { reference: caseDetail.paymentReference })}
              </p>
            ) : (
              <>
                <p className="rounded bg-brand-50 p-3 text-brand-900">{t('payment.simulatedNotice')}</p>
                <div className="flex flex-wrap gap-3">
                  <button type="button" className="btn-primary" disabled={busy} onClick={() => void pay(false)}>
                    {t('payment.pay', { amount: money(type.fee) })}
                  </button>
                  <button type="button" className="btn-secondary" disabled={busy} onClick={() => void pay(true)}>
                    {t('payment.simulateDecline')}
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {step === 'review' && (
          <div className="space-y-4">
            <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
              {type.formSchema.fields.map((field) => (
                <div key={field.name} className="contents">
                  <dt className="font-medium">{text(field.label)}</dt>
                  <dd>{displayValue(values[field.name], field.options, text, t)}</dd>
                </div>
              ))}
              <dt className="font-medium">{t('wizard.steps.documents')}</dt>
              <dd>{documents.map((d) => d.fileName).join(', ') || '—'}</dd>
              {type.fee > 0 && (
                <>
                  <dt className="font-medium">{t('payment.amount')}</dt>
                  <dd>
                    {money(type.fee)} – {caseDetail?.paymentReference ?? t('payment.notPaid')}
                  </dd>
                </>
              )}
            </dl>
            <p>{t('wizard.declaration')}</p>
          </div>
        )}

        <div className="flex flex-wrap gap-3 border-t border-slate-200 pt-4">
          {stepIndex > 0 && (
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => goTo(stepIndex - 1)}>
              {t('wizard.back')}
            </button>
          )}
          {step === 'details' && (
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void saveDetails()}>
              {t('wizard.saveAndContinue')}
            </button>
          )}
          {step === 'documents' && (
            <button type="button" className="btn-primary" disabled={busy} onClick={checkDocuments}>
              {t('wizard.continue')}
            </button>
          )}
          {step === 'payment' && caseDetail?.paymentReference && (
            <button type="button" className="btn-primary" onClick={() => goTo(stepIndex + 1)}>
              {t('wizard.continue')}
            </button>
          )}
          {step === 'review' && (
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void submit()}>
              {t('wizard.submit')}
            </button>
          )}
          {busy && (
            <span role="status" className="self-center text-sm">
              {t('common.saving')}
            </span>
          )}
        </div>
      </div>
    </section>
  )
}

function displayValue(
  value: FormValue | undefined,
  options: RequestType['formSchema']['fields'][number]['options'],
  text: (v: { ro: string; en: string }) => string,
  t: (key: string) => string,
): string {
  if (value === undefined || value === null || value === '') return '—'
  if (typeof value === 'boolean') return value ? t('common.yes') : t('common.no')
  if (isGeoPoint(value)) return `${value.lat}, ${value.lng}`
  const option = options?.find((o) => o.value === value)
  return option ? text(option.label) : String(value)
}
