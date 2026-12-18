import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { fetchMyCases } from '../api/caseApi'
import { fetchMyApplications } from '../api/dossierApi'
import { useAccessToken } from '../auth/useAccessToken'
import { StatusBadge } from '../components/StatusBadge'
import { useAsync } from '../hooks/useAsync'
import { useLocalized } from '../i18n/useLocalized'
import { CardsSkeleton } from '../components/Skeleton'
import { useLiveReload } from '../hooks/useLiveReload'

export function MyRequestsPage() {
  const { t } = useTranslation()
  const { text, date } = useLocalized()
  const token = useAccessToken()
  const { state, reload } = useAsync((signal) => fetchMyCases(token, 0, signal), [token])
  useLiveReload(null, reload)

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="page-title">{t('citizen.title')}</h1>
        <Link to="/services" className="btn-primary">
          {t('citizen.newRequest')}
        </Link>
      </div>

      {state.status === 'loading' && <CardsSkeleton grid={false} />}
      {state.status === 'error' && <p role="alert">{t('errors.LOAD_FAILED')}</p>}
      {state.status === 'success' && state.data.items.length === 0 && <p>{t('citizen.empty')}</p>}
      {state.status === 'success' && state.data.items.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse bg-white text-left">
            <caption className="sr-only">{t('citizen.title')}</caption>
            <thead>
              <tr className="border-b-2 border-slate-300">
                <th scope="col" className="p-3">{t('case.registrationNumber')}</th>
                <th scope="col" className="p-3">{t('case.type')}</th>
                <th scope="col" className="p-3">{t('case.status')}</th>
                <th scope="col" className="p-3">{t('case.submittedAt')}</th>
                <th scope="col" className="p-3">{t('case.dueDate')}</th>
              </tr>
            </thead>
            <tbody>
              {state.data.items.map((c) => (
                <tr key={c.id} className="border-b border-slate-200">
                  <td className="p-3">
                    <Link
                      className="font-mono text-brand-900 underline"
                      to={c.status === 'DRAFT' ? `/citizen/new/${c.requestTypeCode}?case=${c.id}` : `/citizen/cases/${c.id}`}
                    >
                      {c.registrationNumber ?? t('citizen.continueDraft')}
                    </Link>
                  </td>
                  <td className="p-3">{text(c.requestTypeName)}</td>
                  <td className="p-3">
                    <StatusBadge status={c.status} />
                  </td>
                  <td className="p-3">{c.submittedAt ? date(c.submittedAt) : '—'}</td>
                  <td className="p-3">{c.slaDueAt ? date(c.slaDueAt) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <MyApplications token={token} />
    </section>
  )
}

/** The citizen's dossier applications (ADR 0018), under their city hall requests. */
function MyApplications({ token }: { token: string }) {
  const { t } = useTranslation()
  const { state } = useAsync((signal) => fetchMyApplications(token, signal), [token])
  if (state.status !== 'success') return null

  return (
    <section aria-labelledby="my-applications" className="space-y-4 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 id="my-applications" className="section-title">{t('application.mine')}</h2>
        <Link to="/dossiers" className="btn-secondary">{t('application.findDossier')}</Link>
      </div>
      {state.data.length === 0 && <p>{t('application.mineEmpty')}</p>}
      {state.data.length > 0 && (
        <ul className="grid gap-4 md:grid-cols-2">
          {state.data.map((a) => (
            <li key={a.id} className="card card-hover relative space-y-2">
              <p className="text-sm text-slate-700">{a.dossier.organization}</p>
              <h3 className="font-display text-lg font-semibold text-brand-900">
                <Link to={`/citizen/dossiers/${a.id}`} className="after:absolute after:inset-0 focus-visible:outline-none">
                  {a.dossier.title}
                </Link>
              </h3>
              <p className="text-sm">
                {a.status === 'SUBMITTED' ? t('application.statusSubmitted') : t('application.statusDraft', { percent: a.summary.percent })}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
