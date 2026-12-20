import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router'
import { downloadApplicationFile, fetchSubmittedApplication } from '../api/dossierApi'
import { useAccessToken } from '../auth/useAccessToken'
import { CompletenessMeter, FindingList, RequirementRules, StateChip } from '../components/dossier/DossierParts'
import { useAsync } from '../hooks/useAsync'
import { useLocalized } from '../i18n/useLocalized'
import { PageSkeleton } from '../components/Skeleton'

/** A submitted application as the organization sees it: each file with the agent's verdict. */
export function EmployerApplicationPage() {
  const { id = '' } = useParams()
  const { t } = useTranslation()
  const { dateTime } = useLocalized()
  const token = useAccessToken()
  const { state } = useAsync((signal) => fetchSubmittedApplication(token, id, signal), [token, id])

  if (state.status === 'loading') return <PageSkeleton />
  if (state.status === 'error') return <p role="alert">{t('errors.LOAD_FAILED')}</p>

  const application = state.data
  return (
    <section className="space-y-8">
      <Link to="/employer" className="text-brand-900 underline">← {t('employer.title')}</Link>
      <div className="max-w-3xl space-y-3">
        <p className="eyebrow">{application.dossier.title}</p>
        <h1 className="page-title">{application.applicantName}</h1>
        <p className="text-slate-700">{t('employer.sentOn', { date: dateTime(application.submittedAt) })}</p>
      </div>

      <div className="flex flex-wrap items-start gap-6">
        <section aria-labelledby="files-title" className="card min-w-0 flex-[999_1_34rem]">
          <h2 id="files-title" className="section-title">{t('employer.filesTitle')}</h2>
          <ol className="mt-4 space-y-3">
            {application.items.map(({ requirement, file, state: itemState }) => (
              <li key={requirement.id} className="rounded-surface border border-slate-200 bg-slate-50 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-semibold">{requirement.name}</h3>
                    <RequirementRules requirement={requirement} />
                  </div>
                  {itemState !== 'EMPTY' && <StateChip state={itemState} />}
                </div>
                {file && (
                  <div className="mt-3 space-y-2 rounded-lg bg-white p-3">
                    <button
                      type="button"
                      className="text-sm font-medium text-brand-900 underline"
                      onClick={() => void downloadApplicationFile(token, application.id, file, true)}
                    >
                      {t('employer.download', { name: file.fileName })}
                    </button>
                    <FindingList findings={file.findings} />
                  </div>
                )}
                {!file && <p className="mt-2 text-sm text-slate-700">{t('employer.notProvided')}</p>}
              </li>
            ))}
          </ol>
        </section>
        <aside className="flex flex-[1_1_20rem] flex-col gap-4">
          <section className="card space-y-4">
            <h2 className="section-title">{t('application.progressTitle')}</h2>
            <CompletenessMeter summary={application.summary} />
          </section>
          <p className="rounded-surface bg-brand-50 p-4 text-sm text-brand-900">{t('employer.advisory')}</p>
        </aside>
      </div>
    </section>
  )
}
