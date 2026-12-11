import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router'
import {
  deleteApplicationFile,
  downloadApplicationFile,
  fetchApplication,
  submitApplication,
  uploadApplicationFile,
  type ApplicationItem,
  type DossierApplication,
} from '../api/dossierApi'
import { ApiError } from '../api/http'
import { useAccessToken } from '../auth/useAccessToken'
import { CompletenessMeter, FindingList, RequirementRules, StateChip } from '../components/dossier/DossierParts'
import { useFindingText } from '../components/dossier/useFindingText'
import { useAsync } from '../hooks/useAsync'
import { useLocalized } from '../i18n/useLocalized'

const ACCEPT = 'application/pdf,.pdf,image/jpeg,.jpg,.jpeg,image/png,.png'
const MAX_BYTES = 10 * 1024 * 1024

function errorCode(e: unknown): string {
  if (e instanceof ApiError) return e.errors[0]?.code ?? e.code ?? 'GENERIC'
  return 'GENERIC'
}

/**
 * The candidate's application: one row per requested document. Each upload is checked by the agent at once,
 * and the side panel says in plain words what is still needed (ADR 0018).
 */
export function ApplicationPage() {
  const { id = '' } = useParams()
  const { t } = useTranslation()
  const token = useAccessToken()
  const { state } = useAsync((signal) => fetchApplication(token, id, signal), [token, id])
  const [current, setCurrent] = useState<DossierApplication | null>(null)

  if (state.status === 'loading') return <p role="status">{t('common.loading')}</p>
  if (state.status === 'error') return <p role="alert">{t('errors.LOAD_FAILED')}</p>

  const application = current ?? state.data
  return <ApplicationView application={application} token={token} onChange={setCurrent} />
}

function ApplicationView({
  application,
  token,
  onChange,
}: {
  application: DossierApplication
  token: string
  onChange: (a: DossierApplication) => void
}) {
  const { t } = useTranslation()
  const { date } = useLocalized()
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const editable = application.status === 'DRAFT' && application.dossier.open
  const { summary } = application

  const submit = async () => {
    setBusy(true)
    setSubmitError(null)
    try {
      onChange(await submitApplication(token, application.id))
      setConfirming(false)
    } catch (e) {
      setSubmitError(t(`errors.${errorCode(e)}`, { defaultValue: t('errors.GENERIC') }))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="space-y-8">
      <div className="max-w-3xl space-y-3">
        <p className="eyebrow">{application.dossier.organization}</p>
        <h1 className="page-title">{t('application.title', { title: application.dossier.title })}</h1>
        <p className="text-lg text-slate-700">
          {application.status === 'SUBMITTED'
            ? t('application.submittedIntro', { date: date(application.submittedAt) })
            : t('application.intro')}
        </p>
        <Link to={`/dossiers/${application.dossier.code}`} className="text-brand-900 underline">
          {t('application.seeDossier')}
        </Link>
      </div>

      <div className="flex flex-wrap items-start gap-6">
        <section aria-labelledby="docs-title" className="card min-w-0 flex-[999_1_34rem]">
          <h2 id="docs-title" className="section-title">{t('application.documentsTitle')}</h2>
          <ol className="mt-4 space-y-3">
            {application.items.map((item) => (
              <RequirementRow
                key={item.requirement.id}
                item={item}
                application={application}
                token={token}
                editable={editable}
                onChange={onChange}
              />
            ))}
          </ol>
        </section>

        <aside className="flex flex-[1_1_22rem] flex-col gap-4 lg:sticky lg:top-4">
          <section aria-labelledby="progress-title" className="card space-y-4">
            <h2 id="progress-title" className="section-title">{t('application.progressTitle')}</h2>
            <CompletenessMeter summary={summary} />
          </section>

          <AgentMessage application={application} />

          {application.status === 'SUBMITTED' && (
            <p role="status" className="rounded-xl border border-green-600 bg-green-50 p-4 text-green-900">
              {t('application.sent')}
            </p>
          )}

          {editable && (
            <section className="card space-y-3">
              {!confirming && (
                <button
                  type="button"
                  className="btn-accent w-full"
                  disabled={!summary.canSubmit || busy}
                  onClick={() => (summary.errorCount + summary.warningCount > 0 ? setConfirming(true) : void submit())}
                >
                  {t('application.submit')}
                </button>
              )}
              {!summary.canSubmit && <p className="text-sm text-slate-700">{t('application.submitBlocked')}</p>}
              {confirming && (
                <div role="alertdialog" aria-labelledby="confirm-title" className="space-y-3">
                  <p id="confirm-title" className="font-semibold">{t('application.confirmTitle')}</p>
                  <p className="text-sm text-slate-700">{t('application.confirmText')}</p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn-primary" disabled={busy} onClick={() => void submit()}>
                      {t('application.confirmYes')}
                    </button>
                    <button type="button" className="btn-secondary" onClick={() => setConfirming(false)}>
                      {t('application.confirmNo')}
                    </button>
                  </div>
                </div>
              )}
              {submitError && <p role="alert" className="text-red-900">{submitError}</p>}
            </section>
          )}
          {!application.dossier.open && application.status === 'DRAFT' && (
            <p className="card text-red-900">{t('dossiers.closed')}</p>
          )}
        </aside>
      </div>
    </section>
  )
}

/** The agent's message: what is still to do, in the order of the list. */
function AgentMessage({ application }: { application: DossierApplication }) {
  const { t } = useTranslation()
  const text = useFindingText()
  const todos = application.items.flatMap((item) => {
    if (item.state === 'MISSING') return [{ name: item.requirement.name, text: t('application.todoMissing') }]
    if (!item.file || item.state === 'OK') return []
    const problems = item.file.findings.filter((f) => f.severity !== 'INFO')
    return problems.map((f) => ({ name: item.requirement.name, text: text(f) }))
  })
  const anyFile = application.items.some((item) => item.file)

  return (
    <section aria-labelledby="agent-title" aria-live="polite" className="space-y-3 rounded-2xl bg-brand-900 p-6 text-white">
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="flex size-9 items-center justify-center rounded-full bg-accent-400 text-brand-900">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 3l1.8 4.6L18 9.4l-4.2 1.8L12 16l-1.8-4.8L6 9.4l4.2-1.8z" />
          </svg>
        </span>
        <h2 id="agent-title" className="font-display text-xl font-semibold">{t('application.agentTitle')}</h2>
      </div>
      {!anyFile && <p className="text-brand-100">{t('application.agentStart')}</p>}
      {anyFile && todos.length === 0 && <p className="text-brand-100">{t('application.agentDone')}</p>}
      {anyFile && todos.length > 0 && (
        <>
          <p className="text-brand-100">{t('application.agentTodo', { count: todos.length })}</p>
          <ol className="list-decimal space-y-2 pl-5">
            {todos.map((todo, index) => (
              <li key={index}>
                <strong>{todo.name}</strong>: {todo.text}
              </li>
            ))}
          </ol>
        </>
      )}
      <p className="text-sm text-brand-100">{t('application.agentAdvisory')}</p>
    </section>
  )
}

function RequirementRow({
  item,
  application,
  token,
  editable,
  onChange,
}: {
  item: ApplicationItem
  application: DossierApplication
  token: string
  editable: boolean
  onChange: (a: DossierApplication) => void
}) {
  const { t } = useTranslation()
  const inputId = useId()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { requirement, file, state } = item

  const upload = async (selected: File | undefined) => {
    if (!selected) return
    setError(null)
    if (selected.size > MAX_BYTES) {
      setError(t('errors.FILE_TOO_LARGE'))
      return
    }
    setBusy(true)
    try {
      onChange(await uploadApplicationFile(token, application.id, requirement.id, selected))
    } catch (e) {
      setError(t(`errors.${errorCode(e)}`, { defaultValue: t('errors.UPLOAD_FAILED') }))
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!file) return
    setBusy(true)
    try {
      onChange(await deleteApplicationFile(token, application.id, file.id))
    } catch (e) {
      setError(t(`errors.${errorCode(e)}`, { defaultValue: t('errors.GENERIC') }))
    } finally {
      setBusy(false)
    }
  }

  const border =
    state === 'ERROR' ? 'border-red-600' : state === 'WARNING' ? 'border-amber-500' : state === 'MISSING' ? 'border-slate-400' : 'border-slate-200'

  return (
    <li className={`rounded-xl border bg-slate-50 p-4 ${border}`}>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-[1_1_16rem]">
          <h3 className="font-semibold">
            {requirement.name}
            {!requirement.required && <span className="font-normal text-slate-700"> ({t('form.optional')})</span>}
          </h3>
          {requirement.instructions && <p className="text-sm text-slate-700">{requirement.instructions}</p>}
          <RequirementRules requirement={requirement} />
        </div>
        {(file || state === 'MISSING') && <StateChip state={state} />}
      </div>

      {file && (
        <div className="mt-3 space-y-2 rounded-lg bg-white p-3">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <button
              type="button"
              className="font-medium text-brand-900 underline"
              onClick={() => void downloadApplicationFile(token, application.id, file)}
            >
              {file.fileName}
            </button>
            {file.classifier !== 'heuristic' && <span className="text-slate-700">{t('application.checkedByAi')}</span>}
          </p>
          <FindingList findings={file.findings} />
        </div>
      )}

      {editable && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {/* The native input stays in the tab order; its label is the visible button and shows its focus. */}
          <input
            id={inputId}
            type="file"
            accept={ACCEPT}
            className="peer sr-only"
            disabled={busy}
            onChange={(e) => {
              void upload(e.target.files?.[0])
              e.target.value = ''
            }}
          />
          <label
            htmlFor={inputId}
            className={`${file ? 'btn-secondary' : 'btn-primary'} cursor-pointer peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent-500 ${busy ? 'opacity-60' : ''}`}
          >
            {busy ? t('application.checking') : file ? t('application.replace') : t('application.upload')}
            <span className="sr-only"> – {requirement.name}</span>
          </label>
          {file && (
            <button type="button" className="btn-ghost" disabled={busy} onClick={() => void remove()}>
              {t('application.remove')}
              <span className="sr-only"> – {requirement.name}</span>
            </button>
          )}
        </div>
      )}
      {busy && <p role="status" className="mt-2 text-sm text-slate-700">{t('application.checkingLong')}</p>}
      {error && <p role="alert" className="mt-2 text-sm text-red-900">{error}</p>}
    </li>
  )
}
