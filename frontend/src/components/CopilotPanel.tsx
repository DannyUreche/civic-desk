import { useTranslation } from 'react-i18next'
import { fetchCopilot, type CopilotPoint } from '../api/documentApi'
import type { RequestType } from '../api/types'
import { useAccessToken } from '../auth/useAccessToken'
import { useAsync } from '../hooks/useAsync'
import { useLocalized } from '../i18n/useLocalized'
import { LinesSkeleton } from './Skeleton'

/**
 * The clerk's copilot (ADR 0028): what to check on this case and a draft message to the citizen. The points come
 * from rules; the model only words them. Nothing is sent: the draft goes into the message box for the clerk to edit.
 */
export function CopilotPanel({
  caseId,
  type,
  onUseDraft,
}: {
  caseId: string
  type: RequestType
  onUseDraft?: (draft: string) => void
}) {
  const { t, i18n } = useTranslation()
  const { text } = useLocalized()
  const token = useAccessToken()
  const language = i18n.language.startsWith('en') ? 'en' : 'ro'
  const { state, reload } = useAsync(
    (signal) => fetchCopilot(token, caseId, language, signal),
    [token, caseId, language],
  )

  const documentLabel = (code: string | null) =>
    (code && text(type.requiredDocuments.find((r) => r.code === code)?.label)) || code || ''
  const fieldLabel = (name: string | null) =>
    (name && text(type.formSchema.fields.find((f) => f.name === name)?.label)) || name || ''

  const pointText = (p: CopilotPoint) => {
    const what =
      p.code === 'MISSING_DOCUMENT' || p.code === 'PRECHECK_PENDING'
        ? t(`copilot.points.${p.code}`)
        : t(`preCheck.findings.${p.code}`, { field: fieldLabel(p.field) })
    return p.document ? `${documentLabel(p.document)}: ${what}` : what
  }

  /** Without a model the draft is built from the same points, in the clerk's language. */
  const draftFor = (points: CopilotPoint[]) =>
    [t('copilot.draft.greeting'), '', t('copilot.draft.intro'), ...points.map((p) => `- ${pointText(p)}`), '', t('copilot.draft.closing')].join(
      '\n',
    )

  return (
    <div className="card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{t('copilot.title')}</h2>
        <button type="button" className="text-brand-900 underline" onClick={reload}>
          {t('preCheck.refresh')}
        </button>
      </div>
      <p className="text-sm text-slate-600">{t('copilot.advisory')}</p>

      {state.status === 'loading' && <LinesSkeleton />}
      {state.status === 'error' && <p role="alert">{t('errors.DOCUMENT_SERVICE_UNAVAILABLE')}</p>}
      {state.status === 'success' && (
        <>
          {state.data.summary && <p>{state.data.summary}</p>}
          {state.data.points.length === 0 ? (
            <p className="text-green-900">
              <span aria-hidden="true">✓ </span>
              {t('copilot.nothing')}
            </p>
          ) : (
            <>
              <h3 className="font-medium">{t('copilot.toCheck')}</h3>
              <ul className="space-y-1">
                {state.data.points.map((p) => (
                  <li key={`${p.code}-${p.document ?? ''}-${p.field ?? ''}-${p.fileName ?? ''}`} className="text-amber-900">
                    <span aria-hidden="true">⚠ </span>
                    {pointText(p)}
                    {p.fileName && <span className="text-slate-600"> ({p.fileName})</span>}
                  </li>
                ))}
              </ul>
              {onUseDraft && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => onUseDraft(state.data.draft ?? draftFor(state.data.points))}
                >
                  {t('copilot.useDraft')}
                </button>
              )}
            </>
          )}
          <p className="text-xs text-slate-600">
            {t(state.data.source === 'model' ? 'copilot.sourceModel' : 'copilot.sourceRules')}
          </p>
        </>
      )}
    </div>
  )
}
